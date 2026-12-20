"""Makes js/config.js from your keys, so the keys never have to be saved in the code.

On your computer it reads the .env file. On GitHub it reads the repository secrets.
Run it from the us-two folder:  python scripts/make_config.py
"""
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Name in .env / GitHub secrets -> (name in config.js, value used when it's missing)
SETTINGS = {
    'SUPABASE_URL': ('SUPABASE_URL', 'https://YOUR-PROJECT.supabase.co'),
    'SUPABASE_ANON_KEY': ('SUPABASE_ANON_KEY', 'YOUR-ANON-PUBLIC-KEY'),
    'GOOGLE_MAPS_API_KEY': ('GOOGLE_MAPS_KEY', ''),
    'TMDB_API_KEY': ('TMDB_KEY', ''),
    'APP_NAME': ('APP_NAME', 'Us Two'),
}


def read_env_file(path):
    values = {}
    if not path.exists():
        return values
    for line in path.read_text(encoding='utf-8-sig').splitlines():
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        name, value = line.split('=', 1)
        values[name.strip()] = value.strip().strip('"').strip("'")
    return values


def main():
    from_file = read_env_file(ROOT / '.env')
    lines = ['// Made by scripts/make_config.py from .env (or GitHub secrets). Do not edit or commit this file.']
    missing = []
    for env_name, (js_name, fallback) in SETTINGS.items():
        value = os.environ.get(env_name) or from_file.get(env_name) or ''
        if not value:
            if env_name != 'APP_NAME':  # optional, has a good default
                missing.append(env_name)
            value = fallback
        lines.append(f'export const {js_name} = {json.dumps(value)};')
    (ROOT / 'js' / 'config.js').write_text('\n'.join(lines) + '\n', encoding='utf-8')

    print('Made js/config.js')
    if missing:
        print('Not set yet (using placeholders):', ', '.join(missing))
        if 'SUPABASE_URL' in missing or 'SUPABASE_ANON_KEY' in missing:
            print('  -> the app runs in demo mode until the Supabase values are added')
        if 'GOOGLE_MAPS_API_KEY' in missing:
            print('  -> the map uses the simple built-in map until the Google key is added')
        if 'TMDB_API_KEY' in missing:
            print('  -> movies and series are added by hand (no search or posters) until the TMDB key is added')


if __name__ == '__main__':
    main()
