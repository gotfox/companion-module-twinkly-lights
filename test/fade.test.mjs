import test from 'node:test'
import assert from 'node:assert/strict'
import { Fader, lerpVector } from '../dist/fade.js'

/** A clock that only moves when the fader sleeps, so fades run instantly and deterministically. */
const fakeClock = () => {
	let t = 0
	return {
		now: () => t,
		sleep: (ms) =>
			new Promise((resolve) =>
				setImmediate(() => {
					t += ms
					resolve()
				}),
			),
	}
}

test('lerpVector interpolates and rounds each channel', () => {
	assert.deepEqual(lerpVector([0, 100], [100, 0], 0.25), [25, 75])
	assert.deepEqual(lerpVector([0], [255], 0.5), [128])
	assert.deepEqual(lerpVector([10, 20, 30], [10, 20, 30], 0.7), [10, 20, 30])
	assert.deepEqual(lerpVector([0], [10], 0), [0])
	assert.deepEqual(lerpVector([0], [10], 1), [10])
})

test('a fade steps from start to target over the duration and ends exactly on the target', async () => {
	const fader = new Fader(fakeClock())
	const applied = []
	const done = await fader.run('b', [0], [100], { durationMs: 1000, stepMs: 250 }, async (v) => {
		applied.push(v[0])
		return true
	})
	assert.equal(done, true)
	assert.deepEqual(applied, [25, 50, 75, 100])
})

test('a fade ends on time even when the duration is not a multiple of the step', async () => {
	const clock = fakeClock()
	const fader = new Fader(clock)
	let finishedAt = -1
	await fader.run('b', [0], [100], { durationMs: 1000, stepMs: 400 }, async (v) => {
		if (v[0] === 100) finishedAt = clock.now()
		return true
	})
	assert.equal(finishedAt, 1000)
})

test('steps keep a steady rate when each send takes time, instead of adding the send time to every step', async () => {
	let t = 0
	const clock = {
		now: () => t,
		sleep: async (ms) => {
			t += Math.max(0, ms)
		},
	}
	const fader = new Fader(clock)
	const sentAt = []
	await fader.run('b', [0], [100], { durationMs: 500, stepMs: 100 }, async () => {
		sentAt.push(t)
		t += 30 // each send takes 30 ms
		return true
	})
	assert.deepEqual(sentAt, [100, 200, 300, 400, 500])
})

test('a send that overruns the fade never makes the fader sleep for a negative time', async () => {
	let t = 0
	const sleeps = []
	const clock = {
		now: () => t,
		sleep: async (ms) => {
			sleeps.push(ms)
			t += Math.max(0, ms)
		},
	}
	const fader = new Fader(clock)
	await fader.run('b', [0], [100], { durationMs: 300, stepMs: 100 }, async () => {
		t += 250 // a slow controller: the send itself outlasts the time left
		return true
	})
	assert.ok(
		sleeps.every((ms) => ms >= 0),
		`slept for ${sleeps.join(', ')}`,
	)
})

test('a fade never sends the starting value or repeats a value', async () => {
	const fader = new Fader(fakeClock())
	const applied = []
	// 10 steps over a range of 3: most steps round to the same value
	await fader.run('b', [0], [3], { durationMs: 1000, stepMs: 100 }, async (v) => {
		applied.push(v[0])
		return true
	})
	assert.deepEqual(applied, [1, 2, 3])
})

test('fading between identical values sends nothing', async () => {
	const fader = new Fader(fakeClock())
	const applied = []
	const done = await fader.run('b', [50], [50], { durationMs: 1000, stepMs: 100 }, async (v) => {
		applied.push(v)
		return true
	})
	assert.equal(done, true)
	assert.deepEqual(applied, [])
})

test('a zero duration jumps straight to the target', async () => {
	const fader = new Fader(fakeClock())
	const applied = []
	await fader.run('b', [0], [100], { durationMs: 0, stepMs: 100 }, async (v) => {
		applied.push(v[0])
		return true
	})
	assert.deepEqual(applied, [100])
})

test('a fade can interpolate several channels together', async () => {
	const fader = new Fader(fakeClock())
	const applied = []
	await fader.run('c', [0, 0, 0], [100, 50, 0], { durationMs: 200, stepMs: 100 }, async (v) => {
		applied.push(v)
		return true
	})
	assert.deepEqual(applied, [
		[50, 25, 0],
		[100, 50, 0],
	])
})

test('a failed send stops the fade and reports it', async () => {
	const fader = new Fader(fakeClock())
	let calls = 0
	const done = await fader.run('b', [0], [100], { durationMs: 1000, stepMs: 100 }, async () => {
		calls++
		return false
	})
	assert.equal(done, false)
	assert.equal(calls, 1)
})

test('cancel() stops a running fade before its next step', async () => {
	const fader = new Fader(fakeClock())
	const applied = []
	const done = await fader.run('b', [0], [100], { durationMs: 1000, stepMs: 100 }, async (v) => {
		applied.push(v[0])
		if (applied.length === 2) fader.cancel('b')
		return true
	})
	assert.equal(done, false)
	assert.deepEqual(applied, [10, 20])
})

test('starting a new fade on the same channel replaces the old one; other channels are unaffected', async () => {
	const fader = new Fader(fakeClock())
	const slow = []
	const other = []
	const first = fader.run('b', [0], [100], { durationMs: 10_000, stepMs: 100 }, async (v) => {
		slow.push(v[0])
		return true
	})
	const unrelated = fader.run('c', [0], [10], { durationMs: 1000, stepMs: 100 }, async (v) => {
		other.push(v[0])
		return true
	})
	await new Promise((r) => setImmediate(r))
	await new Promise((r) => setImmediate(r))
	const replacement = []
	const second = fader.run('b', [50], [60], { durationMs: 100, stepMs: 100 }, async (v) => {
		replacement.push(v[0])
		return true
	})
	assert.equal(await first, false)
	assert.equal(await second, true)
	assert.equal(await unrelated, true)
	assert.deepEqual(replacement, [60])
	assert.equal(other.at(-1), 10)
	// The replaced fade stopped well short of its target
	assert.ok(slow.length < 10 && slow.at(-1) < 100)
})

test('cancel() returns the last value the fade sent, so a replacement can start from there', async () => {
	const fader = new Fader(fakeClock())
	const sent = []
	const run = fader.run('b', [0], [100], { durationMs: 10_000, stepMs: 100 }, async (v) => {
		sent.push(v[0])
		return true
	})
	for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r))
	assert.ok(sent.length >= 2)
	assert.deepEqual(fader.current('b'), [sent.at(-1)])
	assert.deepEqual(fader.cancel('b'), [sent.at(-1)])
	assert.equal(await run, false)
	assert.equal(fader.current('b'), undefined)
	assert.equal(fader.cancel('b'), undefined, 'nothing is running any more')
})

test('cancel() includes a step that is still being sent, so a replacement does not start behind it', async () => {
	const fader = new Fader(fakeClock())
	let finishSend = () => {}
	const run = fader.run(
		'b',
		[0],
		[100],
		{ durationMs: 1000, stepMs: 100 },
		() =>
			new Promise((resolve) => {
				finishSend = () => resolve(true)
			}),
	)
	for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r))
	// The first step (10) is on its way and has not been acknowledged yet
	assert.deepEqual(fader.cancel('b'), [10])
	finishSend()
	assert.equal(await run, false)
})

test('cancelWhere() stops every fade whose channel the predicate accepts', async () => {
	const fader = new Fader(fakeClock())
	const a = fader.run('color:A', [0], [100], { durationMs: 10_000, stepMs: 100 }, async () => true)
	const b = fader.run('color:B', [0], [100], { durationMs: 10_000, stepMs: 100 }, async () => true)
	const other = fader.run('brightness:A', [0], [10], { durationMs: 1000, stepMs: 100 }, async () => true)
	await new Promise((r) => setImmediate(r))
	fader.cancelWhere((channel) => channel.startsWith('color:'))
	assert.equal(await a, false)
	assert.equal(await b, false)
	assert.equal(await other, true)
})

test('cancelAll() stops every running fade', async () => {
	const fader = new Fader(fakeClock())
	const a = fader.run('a', [0], [100], { durationMs: 10_000, stepMs: 100 }, async () => true)
	const b = fader.run('b', [0], [100], { durationMs: 10_000, stepMs: 100 }, async () => true)
	await new Promise((r) => setImmediate(r))
	fader.cancelAll()
	assert.equal(await a, false)
	assert.equal(await b, false)
})

test('a fade cancelled while its last step is on its way does not report that it reached the target', async () => {
	const fader = new Fader(fakeClock())
	const result = await fader.run('c', [10], [0], { durationMs: 100, stepMs: 50 }, async (value) => {
		if (value[0] === 0) fader.cancel('c')
		return true
	})
	assert.equal(result, false)
})

test('a fade replaced while its last step is on its way does not report that it reached the target', async () => {
	const fader = new Fader(fakeClock())
	let second
	const first = await fader.run('c', [10], [0], { durationMs: 100, stepMs: 50 }, async (value) => {
		if (value[0] === 0) second = fader.run('c', [0], [50], { durationMs: 100, stepMs: 50 }, async () => true)
		return true
	})
	assert.equal(first, false)
	assert.equal(await second, true)
})

test('a fade that is not interrupted still reports that it reached the target', async () => {
	const fader = new Fader(fakeClock())
	assert.equal(await fader.run('c', [10], [0], { durationMs: 100, stepMs: 50 }, async () => true), true)
})

test('claim() marks a channel busy with a one-off command until something else uses the channel', async () => {
	const fader = new Fader(fakeClock())
	const claim = fader.claim('b', [1])
	assert.deepEqual(fader.current('b'), [1])
	assert.equal(claim.isCurrent(), true)
	fader.cancel('b')
	assert.equal(claim.isCurrent(), false)

	const replacedByFade = fader.claim('b', [1])
	const run = fader.run('b', [1], [5], { durationMs: 0, stepMs: 50 }, async () => true)
	assert.equal(replacedByFade.isCurrent(), false)
	await run

	const replacedByClaim = fader.claim('b', [1])
	fader.claim('b', [2])
	assert.equal(replacedByClaim.isCurrent(), false)
})

test('releasing a claim frees the channel, but never one that something newer has taken', () => {
	const fader = new Fader(fakeClock())
	fader.claim('b', [1]).release()
	assert.equal(fader.current('b'), undefined)
	const old = fader.claim('b', [1])
	fader.claim('b', [2])
	old.release()
	assert.deepEqual(fader.current('b'), [2])
})
