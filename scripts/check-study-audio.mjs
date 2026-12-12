// Verify the selected offline takes independently of the local ElevenLabs source files.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const read = path => readFileSync(new URL('../' + path, import.meta.url));
const { clips: study } = JSON.parse(read('assets-src/audio-refresh/study-20261212/delivery.json'));
const { clips: bears } = JSON.parse(read('assets-src/audio-refresh/bear-20261212/delivery.json'));
const clips = [...study, ...bears];
const lines = read('src/voice.ts').toString();
assert.deepEqual(clips.map(c => c.phraseId), ['studyPredict', 'studyStop', 'studyBell', 'studyLight', 'repairChoose', 'repairFix', 'bearChoose', 'bearRide', 'bearArrive']);
for (const c of clips) {
  assert.ok(lines.includes(`  ${c.phraseId}: '${c.text}',`), c.phraseId);
  const data = read('public/voice/' + c.phraseId + '.mp3');
  assert.equal(createHash('sha256').update(data).digest('hex'), c.public.sha256, c.phraseId);
}
console.log(clips.length, 'verified study and shop recordings');
