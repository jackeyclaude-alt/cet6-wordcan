import array
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import math
from pathlib import Path
import subprocess
import wave

ROOT = Path(r'C:\Users\Administrator\AppData\Local\Temp\cet6-audio-assets')
FFMPEG = r'D:\develop\Python\Scripts\ffmpeg.exe'
FFPROBE = r'D:\develop\Python\Scripts\ffprobe.exe'
manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8-sig'))
entries = manifest['entries']
assert len(entries) == 999
source_words = json.loads(Path(manifest['inputJson']).read_text(encoding='utf-8'))['words']
assert [(entry['id'], entry['text']) for entry in entries] == [(entry['id'], entry['word']) for entry in source_words]
assert len({entry['id'] for entry in entries}) == 999
assert len(list(ROOT.glob('*.mp3'))) == 999

def verify_file(entry):
    path = ROOT / entry['file']
    assert path.is_file() and path.stat().st_size > 0, path
    result = subprocess.run([
        FFPROBE, '-v', 'error', '-show_entries',
        'format=duration:stream=codec_name,sample_rate,channels',
        '-of', 'json', str(path)
    ], check=True, capture_output=True, text=True)
    probe = json.loads(result.stdout)
    duration = float(probe['format']['duration'])
    assert math.isfinite(duration) and duration > 0, path
    assert probe['streams'][0]['codec_name'] == 'mp3', path
    assert int(probe['streams'][0]['sample_rate']) == 22050, path
    assert probe['streams'][0]['channels'] == 1, path
    source_id = entry['reusedFromId'] or entry['id']
    with wave.open(str(ROOT / 'wav' / f'{source_id}.wav'), 'rb') as source:
        samples = array.array('h', source.readframes(source.getnframes()))
        assert samples and any(samples), path
        peak = max(abs(value) for value in samples)
        rms = math.sqrt(sum(value * value for value in samples) / len(samples))
    if entry['reusedFromId']:
        assert path.read_bytes() == (ROOT / f'{source_id}.mp3').read_bytes(), path
    return {
        'id': entry['id'], 'text': entry['text'], 'durationSeconds': duration,
        'bytes': path.stat().st_size, 'sourcePcmPeak': peak,
        'sourcePcmRms': round(rms, 4),
        'sha256': hashlib.sha256(path.read_bytes()).hexdigest()
    }

with ThreadPoolExecutor(max_workers=4) as pool:
    results = list(pool.map(verify_file, entries))

sample_ids = sorted(set([1, 2, 3, 999, 1000] + list(range(25, 1000, 50)) + [entry['id'] for entry in entries if entry['reusedFromId']]))
decoded_samples = []
for sample_id in sample_ids:
    result = subprocess.run([
        FFMPEG, '-v', 'error', '-nostdin', '-i', str(ROOT / f'{sample_id}.mp3'),
        '-f', 's16le', '-acodec', 'pcm_s16le', '-ac', '1', 'pipe:1'
    ], check=True, capture_output=True)
    samples = array.array('h', result.stdout)
    assert samples and any(samples), sample_id
    rms = math.sqrt(sum(value * value for value in samples) / len(samples))
    decoded_samples.append({'id': sample_id, 'samples': len(samples), 'pcmRms': round(rms, 4)})

durations = [item['durationSeconds'] for item in results]
total_bytes = sum(item['bytes'] for item in results)
summary = {
    'verification': 'passed', 'voice': manifest['voice'],
    'fileCount': len(results), 'uniqueTextCount': manifest['uniqueTextCount'],
    'sourceIdRange': [min(entry['id'] for entry in entries), max(entry['id'] for entry in entries)],
    'missingIdsWithinSourceRange': sorted(set(range(1, 1001)) - {entry['id'] for entry in entries}),
    'totalMp3Bytes': total_bytes, 'totalMp3MiB': round(total_bytes / (1024 * 1024), 3),
    'minDurationSeconds': min(durations), 'maxDurationSeconds': max(durations),
    'totalDurationSeconds': round(sum(durations), 3),
    'sourcePcmEnergyCheckedCount': len(results),
    'mp3PcmDecodeCheckedCount': len(decoded_samples),
    'minSourcePcmRms': min(item['sourcePcmRms'] for item in results),
    'minSampleDecodedMp3PcmRms': min(item['pcmRms'] for item in decoded_samples),
    'reusedEntries': [entry for entry in entries if entry['reusedFromId']],
    'checks': [
        'All 999 requested IDs exist as nonempty MP3 files.',
        'Every file was probed by FFprobe: MP3, 22050 Hz, mono, positive duration.',
        'All source WAV files have nonzero PCM energy.',
        '26 distributed samples, including duplicates, were decoded from MP3 and checked for nonzero PCM energy.'
    ],
    'limitations': [
        'Offline synthetic US English pronunciation, using source text without spelling changes.',
        'Isolated homographs can have more than one valid pronunciation; pronunciations are selected by the voice engine and were not exhaustively audited against IPA.'
    ],
    'decodedSamples': decoded_samples,
    'files': results
}
summary['checks'][-1] = f'{len(decoded_samples)} distributed samples, including duplicates, were decoded from MP3 and checked for nonzero PCM energy.'
(ROOT / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({key: value for key, value in summary.items() if key not in ['decodedSamples', 'files']}, ensure_ascii=False, indent=2))
