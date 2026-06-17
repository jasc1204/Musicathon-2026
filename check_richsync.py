import httpx, json, os, sys
sys.stdout.reconfigure(encoding='utf-8')
from dotenv import load_dotenv
load_dotenv()
key = os.getenv('MUSIXMATCH_API_KEY')
resp = httpx.get('https://api.musixmatch.com/ws/1.1/track.richsync.get', params={'apikey': key, 'track_id': '158376630'})
data = resp.json()
body = data['message']['body']['richsync']
raw = json.loads(body['richsync_body'])
for i, line in enumerate(raw):
    if 55 <= line['ts'] <= 75:
        print(f'Line {i}: ts={line["ts"]:.2f} te={line["te"]:.2f} x={line["x"]}')
        for w in line['l']:
            if w['c'].strip():
                word_start = line['ts'] + w['o']
                print(f'  "{w["c"]}" starts={word_start:.2f} offset={w["o"]}')
        print()