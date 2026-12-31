import test from 'node:test'
import assert from 'node:assert/strict'
import { ContentCache, RestController } from '../dist/controller.js'

const tick = async () => new Promise((resolve) => setImmediate(resolve))

/** A Pro controller whose effect and playlist lists are held back until `gate.release()`, to model a slow refresh. */
function proController() {
	const calls = []
	let release = () => {}
	const held = new Promise((resolve) => (release = resolve))
	const gate = { release: () => release() }
	const client = {
		host: 'fake',
		family: 'pro',
		selectsByHandle: false,
		getMovies: async () => held.then(() => [{ handle: 1, name: 'Rotor', uuid: 'U1' }]),
		getPlaylists: async () => held.then(() => [{ index: 0, name: 'Xmas', uuid: 'P1' }]),
		getBuiltinEffectCount: async () => 0,
		off: async () => void calls.push('off'),
		playMovie: async (m) => void calls.push(`movie ${m.uuid}`),
		startPlaylist: async (p) => void calls.push(`playlist ${p.uuid}`),
	}
	const logs = []
	const ctl = new RestController(
		client,
		new ContentCache(client),
		(level, message) => logs.push([level, message]),
		() => {},
	)
	return { ctl, calls, gate, logs }
}

test('a Play effect that waits for the effect list is sent before a Lights off that follows it', async () => {
	const { ctl, calls, gate } = proController()
	const movie = ctl.movie({}, { handle: 1 })
	const off = ctl.off({})
	await tick()
	gate.release()
	assert.deepEqual(await Promise.all([movie, off]), [true, true])
	assert.deepEqual(calls, ['movie U1', 'off'])
})

test('a Start playlist that waits for the playlist list is sent before a Lights off that follows it', async () => {
	const { ctl, calls, gate } = proController()
	const playlist = ctl.playlist({}, 0)
	const off = ctl.off({})
	await tick()
	gate.release()
	assert.deepEqual(await Promise.all([playlist, off]), [true, true])
	assert.deepEqual(calls, ['playlist P1', 'off'])
})

test('an effect that is not on the controller is refused with a warning, and the commands behind it still go out', async () => {
	const { ctl, calls, gate, logs } = proController()
	const movie = ctl.movie({}, { handle: 40 })
	const off = ctl.off({})
	await tick()
	gate.release()
	assert.deepEqual(await Promise.all([movie, off]), [false, true])
	assert.deepEqual(calls, ['off'])
	assert.ok(logs.some(([level, message]) => level === 'warn' && message.includes('handle 40')))
})

test('an effect list that cannot be read is reported, and the commands behind it still go out', async () => {
	const calls = []
	const client = {
		host: 'fake',
		family: 'pro',
		selectsByHandle: false,
		getMovies: async () => Promise.reject(new Error('HTTP 500')),
		getPlaylists: async () => Promise.reject(new Error('HTTP 500')),
		getBuiltinEffectCount: async () => 0,
		off: async () => void calls.push('off'),
	}
	const logs = []
	const ctl = new RestController(
		client,
		new ContentCache(client),
		(level, message) => logs.push([level, message]),
		() => {},
	)
	assert.deepEqual(await Promise.all([ctl.movie({}, { handle: 1 }), ctl.off({})]), [false, true])
	assert.deepEqual(calls, ['off'])
	assert.ok(logs.some(([level, message]) => level === 'error' && message.includes('effect list')))
})
