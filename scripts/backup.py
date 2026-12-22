"""Saves a full copy of the app's data and photos on this computer.

Run it from the us-two folder:  python scripts/backup.py
It asks for your app email and password (they are not saved anywhere) and only reads,
so it can't change anything in the app. Each run makes a new folder:

  backups/<date and time>/data/<table>.json   everything you typed in
  backups/<date and time>/photos/...          every photo
  backups/<date and time>/schema.sql          the database setup, for restoring

The backups folder is in .gitignore, so it is never uploaded to GitHub.
"""
import getpass
import json
import os
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

from make_config import read_env_file

ROOT = Path(__file__).resolve().parent.parent
PAGE = 500

# Table -> columns that identify a row (keeps the order steady while reading page by page)
TABLES = {
    'profiles': 'id',
    'settings': 'id',
    'countdowns': 'id',
    'places': 'id',
    'moments': 'id',
    'coupons': 'id',
    'watchlist': 'id',
    'quiz_questions': 'id',
    'quiz_answers': 'question_id,answerer',
}


class Supabase:
    def __init__(self, url, key):
        self.url = url.rstrip('/')
        self.headers = {'apikey': key, 'User-Agent': 'backup-script'}

    def call(self, path, body=None, headers=None, tries=3):
        """Returns (bytes, response headers). Retries when the connection hiccups."""
        data = None if body is None else json.dumps(body).encode()
        all_headers = {**self.headers, **(headers or {})}
        if data is not None:
            all_headers['Content-Type'] = 'application/json'
        for attempt in range(1, tries + 1):
            try:
                req = urllib.request.Request(self.url + path, data=data, headers=all_headers)
                with urllib.request.urlopen(req, timeout=60) as res:
                    return res.read(), res.headers
            except urllib.error.HTTPError as err:
                if err.code < 500 and err.code != 429 or attempt == tries:
                    raise
            except OSError:
                if attempt == tries:
                    raise
            time.sleep(attempt * 2)

    def sign_in(self, email, password):
        raw, _ = self.call('/auth/v1/token?grant_type=password', {'email': email, 'password': password})
        self.headers['Authorization'] = 'Bearer ' + json.loads(raw)['access_token']

    def table(self, name, order):
        rows = []
        while True:
            raw, headers = self.call(
                f'/rest/v1/{name}?select=*&order={order}&limit={PAGE}&offset={len(rows)}',
                headers={'Prefer': 'count=exact'})
            page = json.loads(raw)
            rows += page
            total = int(headers['Content-Range'].split('/')[1])
            if len(rows) >= total:
                return rows
            if not page:
                raise RuntimeError(f'{name}: got {len(rows)} of {total} rows')

    def photo_paths(self, folder=''):
        found, offset = [], 0
        while True:
            raw, _ = self.call('/storage/v1/object/list/photos', {
                'prefix': folder, 'limit': PAGE, 'offset': offset,
                'sortBy': {'column': 'name', 'order': 'asc'}})
            page = json.loads(raw)
            for item in page:
                path = f"{folder}/{item['name']}" if folder else item['name']
                if item.get('id') is None:  # a folder
                    found += self.photo_paths(path)
                elif item['name'] != '.emptyFolderPlaceholder':
                    found.append(path)
            if len(page) < PAGE:
                return found
            offset += PAGE

    def photo(self, path):
        return self.call('/storage/v1/object/authenticated/photos/' + urllib.parse.quote(path))[0]


def main():
    env = read_env_file(ROOT / '.env')
    url = os.environ.get('SUPABASE_URL') or env.get('SUPABASE_URL')
    key = os.environ.get('SUPABASE_ANON_KEY') or env.get('SUPABASE_ANON_KEY')
    if not url or not key:
        sys.exit('SUPABASE_URL and SUPABASE_ANON_KEY are missing in .env')

    api = Supabase(url, key)
    print('Sign in with the same email and password as in the app.')
    email = input('Email: ').strip()
    password = getpass.getpass('Password (stays invisible while you type): ')
    try:
        api.sign_in(email, password)
    except urllib.error.HTTPError as err:
        if err.code == 400:
            sys.exit('That email or password is not right. Nothing was saved, try again.')
        raise

    backups = Path(os.environ.get('BACKUP_DIR') or ROOT / 'backups')
    name = datetime.now().strftime('%Y-%m-%d_%H-%M-%S')
    # The folder keeps the "unfinished" name until everything is safely in it.
    work = backups / f'unfinished_{name}'
    (work / 'data').mkdir(parents=True)

    print('\nSaving data...')
    tables = {}
    for table, order in TABLES.items():
        tables[table] = api.table(table, order)
        text = json.dumps(tables[table], ensure_ascii=False, indent=2)
        (work / 'data' / f'{table}.json').write_text(text, encoding='utf-8')
        print(f'  {table}: {len(tables[table])}')
    if not tables['profiles']:
        sys.exit('The database came back empty, so this is NOT a good backup.')
    shutil.copy(ROOT / 'supabase' / 'schema.sql', work / 'schema.sql')

    used = {p for m in tables['moments'] for p in m['photos'] or []}
    paths = sorted(used | set(api.photo_paths()))
    print(f'\nSaving {len(paths)} photos...')

    def save(path):
        try:
            content = api.photo(path)
            if not content:
                raise RuntimeError('the file is empty')
            target = work / 'photos' / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
            return len(content), None
        except Exception as err:
            return 0, f'{path}: {err}'

    size, failed = 0, []
    with ThreadPoolExecutor(6) as pool:
        for done, (got, error) in enumerate(pool.map(save, paths), 1):
            size += got
            if error:
                failed.append(error)
            if done % 25 == 0 or done == len(paths):
                print(f'  {done} of {len(paths)}')

    if failed:
        print(f'\nNOT COMPLETE: {len(failed)} photos could not be saved:')
        print('\n'.join('  ' + f for f in failed))
        sys.exit(f'Everything else is in {work}\nRun the backup again to get a complete one.')

    final = backups / name
    # Windows can briefly lock a new folder (antivirus, or VS Code looking at it), so try a few times.
    for attempt in range(10):
        try:
            work.rename(final)
            break
        except PermissionError:
            time.sleep(1)
    else:
        final = work
        print('\nThe backup is complete, but Windows would not let me rename the folder.'
              '\nYou can remove "unfinished_" from its name yourself.')
    print(f'\nDone! {len(tables["moments"])} memories and {len(paths)} photos ({size / 1e6:.0f} MB) are saved in:\n{final}')


if __name__ == '__main__':
    main()
