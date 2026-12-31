import test from 'node:test'
import assert from 'node:assert/strict'
import { Fader } from '../dist/fade.js'
import { initialState } from '../dist/state.js'
import {
	adjustBrightness,
	adjustFades,
	brightnessFades,
	cancelBrightnessFades,
	cancelColorFades,
	cancelFadesForOff,
	setBrightnessFilter,
	colorFades,
	isModePath,
	setBrightness,
	setColor,
	startBrightness,
	stateApplies,
	targetsOverlap,
} from '../dist/fade-actions.js'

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

/** A stand-in for the module instance with just what the fade helpers use. */
function fakeHost(state = {}, kind = 'osc', zeroBrightnessIsOff = false) {
	const host = {
		state: { ...initialState(), ...state },
		fader: new Fader(fakeClock()),
		sentBrightness: [],
		sentColor: [],
		sentColorOptions: [],
		sentOff: 0,
		logs: [],
		controller: {
			kind,
			zeroBrightnessIsOff,
			off: async () => {
				host.sentOff += 1
				host.sentBrightness.push('off')
				return true
			},
			brightness: async (_target, command) => {
				host.sentBrightness.push(command)
				return true
			},
			color: async (_target, color, options) => {
				host.sentColor.push(color)
				host.sentColorOptions.push(options)
				return true
			},
		},
		resolveDeviceId: (target) => target?.id ?? 'TwPRO1',
		setState: (patch) => {
			host.state = { ...host.state, ...patch }
		},
		log: (level, message) => host.logs.push([level, message]),
	}
	return host
}

const TARGET = {}

test('startBrightness: the stored level, 100 while the filter is off, null when unknown', () => {
	assert.equal(startBrightness({ ...initialState(), brightness: 40, brightnessFilter: 'enabled' }), 40)
	assert.equal(startBrightness({ ...initialState(), brightness: 40, brightnessFilter: 'disabled' }), 100)
	assert.equal(startBrightness({ ...initialState(), brightness: 40, brightnessFilter: 'unknown' }), 40)
	assert.equal(startBrightness(initialState()), null)
})

test('set brightness without a fade sends once and records it', async () => {
	const host = fakeHost({ brightness: 100, brightnessFilter: 'enabled' })
	assert.equal(await setBrightness(host, TARGET, 50, 0), true)
	assert.deepEqual(host.sentBrightness, [{ mode: 'enabled', type: 'A', value: 50 }])
	assert.equal(host.state.brightness, 50)
	assert.equal(host.state.brightnessFilter, 'enabled')
})

test('set brightness with a fade steps down to the target, absolute and enabled', async () => {
	const host = fakeHost({ brightness: 100, brightnessFilter: 'enabled' })
	assert.equal(await setBrightness(host, TARGET, 50, 1), true)
	const values = host.sentBrightness.map((c) => c.value)
	assert.ok(values.length >= 5, `expected several steps, got ${values.length}`)
	assert.equal(values.at(-1), 50)
	assert.deepEqual(
		values,
		[...values].sort((a, b) => b - a),
	)
	for (const c of host.sentBrightness) {
		assert.equal(c.mode, 'enabled')
		assert.equal(c.type, 'A')
	}
	assert.equal(host.state.brightness, 50)
})

test('REST fades use fewer, slower steps than OSC', async () => {
	const osc = fakeHost({ brightness: 0, brightnessFilter: 'enabled' }, 'osc')
	const rest = fakeHost({ brightness: 0, brightnessFilter: 'enabled' }, 'rest')
	await setBrightness(osc, TARGET, 100, 2)
	await setBrightness(rest, TARGET, 100, 2)
	assert.ok(rest.sentBrightness.length < osc.sentBrightness.length)
})

test('a fade starts from 100 when the brightness filter is off', async () => {
	const host = fakeHost({ brightness: 10, brightnessFilter: 'disabled' })
	await setBrightness(host, TARGET, 60, 1)
	assert.ok(host.sentBrightness[0].value <= 100 && host.sentBrightness[0].value > 60)
	assert.equal(host.sentBrightness.at(-1).value, 60)
})

test('a fade with an unknown starting level is sent instantly, with a warning', async () => {
	const host = fakeHost({}, 'osc')
	assert.equal(await setBrightness(host, TARGET, 30, 5), true)
	assert.deepEqual(host.sentBrightness, [{ mode: 'enabled', type: 'A', value: 30 }])
	assert.ok(host.logs.some(([level]) => level === 'warn'))
})

test('adjust with a fade becomes an absolute fade to start + change', async () => {
	const host = fakeHost({ brightness: 40, brightnessFilter: 'enabled' })
	await adjustBrightness(host, TARGET, 20, 1)
	assert.ok(host.sentBrightness.length > 1)
	assert.equal(host.sentBrightness.at(-1).value, 60)
	assert.ok(host.sentBrightness.every((c) => c.type === 'A'))
})

test('adjust clamps the target to 0-100', async () => {
	const host = fakeHost({ brightness: 90, brightnessFilter: 'enabled' })
	await adjustBrightness(host, TARGET, 50, 1)
	assert.equal(host.sentBrightness.at(-1).value, 100)
})

test('adjust without a fade, or with an unknown level, sends the relative command', async () => {
	const known = fakeHost({ brightness: 40, brightnessFilter: 'enabled' })
	await adjustBrightness(known, TARGET, -10, 0)
	assert.deepEqual(known.sentBrightness, [{ mode: 'enabled', type: 'R', value: -10 }])
	assert.equal(known.state.brightness, 30)

	const unknown = fakeHost({})
	await adjustBrightness(unknown, TARGET, 15, 3)
	assert.deepEqual(unknown.sentBrightness, [{ mode: 'enabled', type: 'R', value: 15 }])
})

test('set color without a fade sends once and records mode and color', async () => {
	const host = fakeHost({ mode: 'movie' })
	const red = { red: 255, green: 0, blue: 0 }
	assert.equal(await setColor(host, TARGET, red, 0), true)
	assert.deepEqual(host.sentColor, [red])
	assert.equal(host.state.mode, 'color')
	assert.deepEqual(host.state.color, red)
})

test('a color fade runs from the current color when already in color mode', async () => {
	const host = fakeHost({ mode: 'color', color: { red: 0, green: 0, blue: 0 } })
	assert.equal(await setColor(host, TARGET, { red: 100, green: 50, blue: 0 }, 1), true)
	assert.ok(host.sentColor.length > 2)
	assert.deepEqual(host.sentColor.at(-1), { red: 100, green: 50, blue: 0 })
	const reds = host.sentColor.map((c) => c.red)
	assert.deepEqual(
		reds,
		[...reds].sort((a, b) => a - b),
	)
	assert.deepEqual(host.state.color, { red: 100, green: 50, blue: 0 })
})

test('a color fade sets the color first, then uses the cheaper update for the remaining steps', async () => {
	const host = fakeHost({ mode: 'color', color: { red: 0, green: 0, blue: 0 } }, 'rest')
	await setColor(host, TARGET, { red: 100, green: 0, blue: 0 }, 1)
	assert.ok(host.sentColorOptions.length > 2)
	assert.deepEqual(host.sentColorOptions[0], { alreadySolid: false })
	assert.ok(host.sentColorOptions.slice(1).every((o) => o.alreadySolid === true))
})

test('an instant color change always sets the mode', async () => {
	const host = fakeHost({ mode: 'color', color: { red: 1, green: 1, blue: 1 } })
	await setColor(host, TARGET, { red: 9, green: 9, blue: 9 }, 0)
	assert.deepEqual(host.sentColorOptions, [{ alreadySolid: false }])
})

test('a color fade outside color mode is sent instantly, with a warning', async () => {
	const host = fakeHost({ mode: 'movie' })
	const blue = { red: 0, green: 0, blue: 255 }
	assert.equal(await setColor(host, TARGET, blue, 3), true)
	assert.deepEqual(host.sentColor, [blue])
	assert.ok(host.logs.some(([level]) => level === 'warn'))
})

test('a new brightness command cancels a fade that is still running', async () => {
	const host = fakeHost({ brightness: 0, brightnessFilter: 'enabled' })
	const slow = setBrightness(host, TARGET, 100, 30)
	await new Promise((r) => setImmediate(r))
	await new Promise((r) => setImmediate(r))
	await setBrightness(host, TARGET, 5, 0)
	assert.equal(await slow, false)
	assert.equal(host.sentBrightness.at(-1).value, 5)
	assert.equal(host.state.brightness, 5)
})

test('a change is only reported as a fade when steps will actually be sent', () => {
	const bright = fakeHost({ brightness: 100, brightnessFilter: 'enabled' })
	assert.equal(brightnessFades(bright, TARGET, 2, 50), true)
	assert.equal(brightnessFades(bright, TARGET, 0, 50), false, 'no fade time')
	assert.equal(brightnessFades(bright, TARGET, 2, 100), false, 'already at that level')
	assert.equal(brightnessFades(fakeHost({}), TARGET, 2, 50), false, 'unknown starting level')
	assert.equal(adjustFades(bright, TARGET, 2, -20), true)
	assert.equal(adjustFades(bright, TARGET, 2, 20), false, 'clamped to where it already is')
	assert.equal(adjustFades(fakeHost({}), TARGET, 2, -20), false)

	const red = { red: 255, green: 0, blue: 0 }
	const blue = { red: 0, green: 0, blue: 255 }
	const inColor = fakeHost({ mode: 'color', color: red })
	assert.equal(colorFades(inColor, TARGET, 2, blue), true)
	assert.equal(colorFades(inColor, TARGET, 0, blue), false, 'no fade time')
	assert.equal(colorFades(inColor, TARGET, 2, red), false, 'already that color')
	assert.equal(colorFades(fakeHost({ mode: 'movie' }), TARGET, 2, red), false, 'not in color mode')
	assert.equal(colorFades(fakeHost({ mode: 'color' }), TARGET, 2, red), false, 'color not known')
})

const ticks = async (n = 8) => {
	for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r))
}

test('a fade interrupted by another command starts the next one from where it got to', async () => {
	const host = fakeHost({ brightness: 0, brightnessFilter: 'enabled' })
	const slow = setBrightness(host, TARGET, 100, 30)
	await ticks()
	const reached = host.sentBrightness.at(-1).value
	assert.ok(reached > 0 && reached < 100, `interrupted at ${reached}`)
	const before = host.sentBrightness.length
	assert.equal(await adjustBrightness(host, TARGET, 10, 1), true)
	assert.equal(await slow, false)
	const resumed = host.sentBrightness.slice(before).map((c) => c.value)
	assert.ok(resumed[0] >= reached, `restarted from ${resumed[0]} after being interrupted at ${reached}`)
	assert.equal(resumed.at(-1), reached + 10)
})

test('a color fade interrupted by another color starts the next fade from the color it reached', async () => {
	const red = { red: 255, green: 0, blue: 0 }
	const host = fakeHost({ mode: 'color', color: red })
	const slow = setColor(host, TARGET, { red: 0, green: 0, blue: 255 }, 30)
	await ticks()
	const reached = host.sentColor.at(-1)
	assert.ok(reached.red < 255 && reached.blue > 0, 'the first fade made progress')
	const before = host.sentColor.length
	assert.equal(await setColor(host, TARGET, { red: 0, green: 255, blue: 0 }, 1), true)
	assert.equal(await slow, false)
	const resumed = host.sentColor.slice(before)
	assert.ok(resumed[0].red <= reached.red, `restarted from red ${resumed[0].red}, was at ${reached.red}`)
})

test('a fade aimed at another OSC controller does not start from the connection state', async () => {
	const other = { target: 'device', id: 'B' }
	const host = fakeHost(
		{ brightness: 20, brightnessFilter: 'enabled', mode: 'color', color: { red: 0, green: 0, blue: 0 } },
		'osc',
	)
	// The connection's own controller still fades from the state
	assert.equal(brightnessFades(host, { target: 'default' }, 2, 100), true)
	assert.equal(brightnessFades(host, TARGET, 2, 100), true)
	// An override has no known starting point
	assert.equal(brightnessFades(host, other, 2, 100), false)
	assert.equal(colorFades(host, other, 2, { red: 255, green: 0, blue: 0 }), false)
	assert.equal(await setBrightness(host, other, 100, 2), true)
	assert.deepEqual(host.sentBrightness, [{ mode: 'enabled', type: 'A', value: 100 }])
	assert.ok(host.logs.some(([level]) => level === 'warn'))
})

test('the state belongs to the connection controller: only default targets (and REST) record into it', () => {
	const osc = fakeHost({}, 'osc')
	assert.equal(stateApplies(osc, {}), true)
	assert.equal(stateApplies(osc, { target: 'default' }), true)
	assert.equal(stateApplies(osc, { target: 'device', id: 'B' }), false)
	assert.equal(stateApplies(osc, { target: 'pro' }), false)
	assert.equal(stateApplies(fakeHost({}, 'rest'), { target: 'device', id: 'B' }), true)
})

test('a change aimed at another OSC controller is sent but leaves the connection state alone', async () => {
	const other = { target: 'device', id: 'B' }
	const red = { red: 255, green: 0, blue: 0 }
	const host = fakeHost({ brightness: 20, brightnessFilter: 'enabled', mode: 'movie' }, 'osc')
	await setBrightness(host, other, 100, 0)
	await adjustBrightness(host, other, -10, 0)
	await setColor(host, other, red, 0)
	assert.equal(host.sentBrightness.length, 2)
	assert.equal(host.sentColor.length, 1)
	assert.equal(host.state.brightness, 20)
	assert.equal(host.state.mode, 'movie')
	assert.equal(host.state.color, null)
	// The connection's own controller still records
	await setBrightness(host, TARGET, 50, 0)
	assert.equal(host.state.brightness, 50)
})

test('a raw OSC path is recognised as a mode change, however it is written', () => {
	assert.equal(isModePath('application/mode'), true)
	assert.equal(isModePath('/application/mode'), true)
	assert.equal(isModePath('//application/mode'), true)
	assert.equal(isModePath('  application/mode  '), true)
	assert.equal(isModePath('application/mode/'), true)
	assert.equal(isModePath('application/modes'), false)
	assert.equal(isModePath('led/out/brightness'), false)
	assert.equal(isModePath('movies/current'), false)
	assert.equal(isModePath(''), false)
})

test('with REST a target override is ignored, so fades still start from the connection state', () => {
	const host = fakeHost({ brightness: 20, brightnessFilter: 'enabled' }, 'rest')
	assert.equal(brightnessFades(host, { target: 'device', id: 'B' }, 2, 100), true)
})

test('fades for different controllers run side by side', async () => {
	const host = fakeHost({ brightness: 100, brightnessFilter: 'enabled' })
	const a = setBrightness(host, { id: 'A' }, 20, 1)
	const b = setBrightness(host, { id: 'B' }, 30, 1)
	assert.equal(await a, true)
	assert.equal(await b, true)
})

test('cancelColorFades stops color fades for every controller and leaves brightness fades alone', async () => {
	const red = { red: 255, green: 0, blue: 0 }
	const blue = { red: 0, green: 0, blue: 255 }
	const host = fakeHost({ mode: 'color', color: red, brightness: 100, brightnessFilter: 'enabled' })
	const a = setColor(host, { id: 'A' }, blue, 30)
	const b = setColor(host, { id: 'B' }, blue, 30)
	const level = setBrightness(host, { id: 'A' }, 50, 1)
	await ticks()
	cancelColorFades(host, { id: '*' })
	const sentColors = host.sentColor.length
	assert.equal(await a, false)
	assert.equal(await b, false)
	assert.equal(await level, true, 'the brightness fade carried on')
	assert.equal(host.sentColor.length, sentColors, 'no color step was sent after the cancel')
})

test('cancelBrightnessFades stops brightness fades for every controller', async () => {
	const host = fakeHost({ brightness: 0, brightnessFilter: 'enabled' })
	const a = setBrightness(host, { id: 'A' }, 100, 30)
	const b = setBrightness(host, { id: 'B' }, 100, 30)
	await ticks()
	cancelBrightnessFades(host, { id: '*' })
	assert.equal(await a, false)
	assert.equal(await b, false)
})

test('which OSC device IDs overlap: wildcards cover what they match, exact IDs only themselves', () => {
	assert.equal(targetsOverlap('*', 'TwPRO1'), true)
	assert.equal(targetsOverlap('TwPRO1', '*'), true)
	assert.equal(targetsOverlap('*', '*'), true)
	assert.equal(targetsOverlap('TwPRO*', 'TwPRO304950a00f6c'), true)
	assert.equal(targetsOverlap('TwPRO304950a00f6c', 'TwPRO*'), true)
	assert.equal(targetsOverlap('TwPRO*', 'TwPLUS*'), false)
	assert.equal(targetsOverlap('TwPRO*', 'TwPLUSabc'), false)
	assert.equal(targetsOverlap('TwPRO1', 'TwPRO1'), true)
	assert.equal(targetsOverlap('TwPRO1', 'TwPRO2'), false)
	assert.equal(targetsOverlap('TwPRO3*', 'TwPRO*'), true, 'a narrower wildcard sits inside a wider one')
})

test('cancelling is limited to the targets the command reaches', async () => {
	const host = fakeHost({ brightness: 0, brightnessFilter: 'enabled' })
	const a = setBrightness(host, { id: 'TwPROa' }, 100, 30)
	const b = setBrightness(host, { id: 'TwPROb' }, 100, 30)
	const plus = setBrightness(host, { id: 'TwPLUSc' }, 100, 30)
	await ticks()
	cancelBrightnessFades(host, { id: 'TwPROb' })
	assert.equal(await b, false, 'the targeted controller stopped')
	cancelBrightnessFades(host, { id: 'TwPRO*' })
	assert.equal(await a, false, 'a wildcard reaches every PRO')
	cancelBrightnessFades(host, { id: 'TwPLUSc' })
	assert.equal(await plus, false)
})

test('a command aimed at one controller leaves fades on unrelated controllers running', async () => {
	const red = { red: 255, green: 0, blue: 0 }
	const blue = { red: 0, green: 0, blue: 255 }
	const host = fakeHost({ mode: 'color', color: red })
	const a = setColor(host, { id: 'TwPROa' }, blue, 30)
	const b = setColor(host, { id: 'TwPROb' }, { red: 0, green: 255, blue: 0 }, 1)
	await ticks()
	cancelColorFades(host, { id: 'TwPROa' })
	assert.equal(await a, false)
	assert.equal(await b, true, 'the other controller carried on to its target')
})

test('a command to a wildcard replaces fades on the controllers it covers, and the reverse', async () => {
	const host = fakeHost({ brightness: 0, brightnessFilter: 'enabled' })
	const a = setBrightness(host, { id: 'TwPROa' }, 100, 30)
	await ticks()
	assert.equal(await setBrightness(host, { id: 'TwPRO*' }, 50, 0), true)
	assert.equal(await a, false, 'the fade on the covered controller stopped')
	const sent = host.sentBrightness.length
	await ticks()
	assert.equal(host.sentBrightness.length, sent, 'nothing more was sent by the replaced fade')
	assert.equal(host.sentBrightness.at(-1).value, 50)

	// And a color change to one controller replaces a running fade on a wildcard it falls inside
	const red = { red: 255, green: 0, blue: 0 }
	const colorHost = fakeHost({ mode: 'color', color: red })
	const wide = setColor(colorHost, { id: 'TwPROa' }, { red: 0, green: 0, blue: 255 }, 30)
	await ticks()
	assert.equal(await setColor(colorHost, { id: 'TwPRO*' }, { red: 0, green: 255, blue: 0 }, 0), true)
	assert.equal(await wide, false)
})

test('a wildcard target has no single starting level, so it is sent instantly', async () => {
	const host = fakeHost({
		brightness: 20,
		brightnessFilter: 'enabled',
		mode: 'color',
		color: { red: 0, green: 0, blue: 0 },
	})
	for (const id of ['*', 'TwPRO*']) {
		assert.equal(brightnessFades(host, { id }, 2, 100), false, `${id}: brightness`)
		assert.equal(adjustFades(host, { id }, 2, 20), false, `${id}: adjust`)
		assert.equal(colorFades(host, { id }, 2, { red: 255, green: 0, blue: 0 }), false, `${id}: color`)
	}
	assert.equal(await setBrightness(host, { id: '*' }, 100, 2), true)
	assert.deepEqual(host.sentBrightness, [{ mode: 'enabled', type: 'A', value: 100 }])
	assert.ok(host.logs.some(([level]) => level === 'warn'))
	// A single controller still fades from the state, and REST is not affected by the target
	assert.equal(
		brightnessFades(fakeHost({ brightness: 20, brightnessFilter: 'enabled' }), { id: 'TwPROa' }, 2, 100),
		true,
	)
	assert.equal(
		brightnessFades(fakeHost({ brightness: 20, brightnessFilter: 'enabled' }, 'rest'), { id: '*' }, 2, 100),
		true,
	)
})

test('a wildcard fades from the state read back from the connection controller, which is the only one it reaches', async () => {
	// Over OSC a wildcard goes to the configured IP, so it reaches that controller and its group, which follow it
	const read = {
		source: 'controller',
		brightness: 20,
		brightnessFilter: 'enabled',
		mode: 'color',
		color: { red: 0, green: 0, blue: 0 },
	}
	for (const id of ['*', 'TwPRO*']) {
		const host = fakeHost(read)
		assert.equal(brightnessFades(host, { id }, 2, 100), true, `${id}: brightness`)
		assert.equal(adjustFades(host, { id }, 2, 20), true, `${id}: adjust`)
		assert.equal(colorFades(host, { id }, 2, { red: 255, green: 0, blue: 0 }), true, `${id}: color`)
	}
	const host = fakeHost(read)
	assert.equal(await setBrightness(host, { id: 'TwPRO*' }, 40, 1), true)
	assert.ok(host.sentBrightness.length > 1, 'a real fade, not one jump')
	assert.equal(host.sentBrightness.at(-1).value, 40)
	assert.equal(host.state.brightness, 40)
	const colorHost = fakeHost(read)
	assert.equal(await setColor(colorHost, { id: '*' }, { red: 255, green: 0, blue: 0 }, 1), true)
	assert.ok(colorHost.sentColor.length > 1)
	assert.deepEqual(colorHost.sentColor.at(-1), { red: 255, green: 0, blue: 0 })
	assert.equal(colorHost.logs.length, 0, 'no instant-fallback warning')
})

test('a wildcard still has no starting point when the state is only assumed, or the target overrides the default', () => {
	const assumed = fakeHost({ source: 'assumed', brightness: 20, brightnessFilter: 'enabled' })
	assert.equal(
		brightnessFades(assumed, { id: 'TwPRO*' }, 2, 100),
		false,
		'a broadcast address can reach controllers in other states',
	)
	const read = fakeHost({ source: 'controller', brightness: 20, brightnessFilter: 'enabled' })
	assert.equal(
		brightnessFades(read, { target: 'wildcard', id: '*' }, 2, 100),
		false,
		'an override is not the connection controller',
	)
})

test('a command that cannot be addressed cancels nothing', async () => {
	const host = fakeHost({ brightness: 0, brightnessFilter: 'enabled' })
	const run = setBrightness(host, { id: 'TwPROa' }, 100, 1)
	await ticks()
	host.resolveDeviceId = () => null // for example a specific controller with an invalid MAC
	cancelBrightnessFades(host, { id: 'x' })
	assert.equal(await run, true)
})

test('setting 100% when the filter is off and the level is already 100% still sends the enabling command', async () => {
	const host = fakeHost({ brightness: 100, brightnessFilter: 'disabled' })
	assert.equal(await setBrightness(host, TARGET, 100, 3), true)
	assert.deepEqual(host.sentBrightness, [{ mode: 'enabled', type: 'A', value: 100 }])
	assert.equal(host.state.brightnessFilter, 'enabled')
})

test('fading to the color already showing sends it once instead of doing nothing', async () => {
	const red = { red: 255, green: 0, blue: 0 }
	const host = fakeHost({ mode: 'color', color: red })
	assert.equal(await setColor(host, TARGET, red, 3), true)
	assert.deepEqual(host.sentColor, [red])
})

test('a failed send during a fade reports false', async () => {
	const host = fakeHost({ brightness: 100, brightnessFilter: 'enabled' })
	host.controller.brightness = async () => false
	assert.equal(await setBrightness(host, TARGET, 0, 1), false)
})

// Retail Twinkly lights (Line, Squares) treat brightness 0 as "turn off and reset to full", so a fade to 0
// stops at 1% and then switches the light off, leaving the stored brightness at 1% for the next fade in.
const retailHost = (state = {}) =>
	fakeHost({ brightness: 99, brightnessFilter: 'enabled', mode: 'movie', ...state }, 'rest', true)
const sentValues = (host) => host.sentBrightness.map((c) => (c === 'off' ? 'off' : c.value))

test('retail lights: a fade to 0 stops at 1%, then switches off, and never sends 0', async () => {
	const host = retailHost()
	assert.equal(await setBrightness(host, TARGET, 0, 5), true)
	const sent = sentValues(host)
	assert.deepEqual(sent.slice(-2), [1, 'off'])
	assert.ok(!sent.includes(0), `sent a 0: ${sent}`)
	assert.equal(sent.filter((v) => v === 'off').length, 1)
	assert.equal(host.state.brightness, 1)
	assert.equal(host.state.mode, 'off')
	assert.equal(host.state.brightnessFilter, 'enabled')
})

test('retail lights: from 1% a fade to 0 only switches off (a brightness sent to a light that is off turns it on)', async () => {
	const host = retailHost({ brightness: 1 })
	assert.equal(await setBrightness(host, TARGET, 0, 5), true)
	assert.deepEqual(sentValues(host), ['off'])
	assert.equal(host.state.brightness, 1)
	assert.equal(host.state.mode, 'off')
})

test('retail lights: setting 0 without a fade sends 1% and then off', async () => {
	const host = retailHost()
	assert.equal(await setBrightness(host, TARGET, 0, 0), true)
	assert.deepEqual(sentValues(host), [1, 'off'])
	assert.equal(host.state.brightness, 1)
	assert.equal(host.state.mode, 'off')
})

test('retail lights: setting 0 from an unknown level still sends 1% and then off, and says the fade was skipped', async () => {
	const host = retailHost({ brightness: null, brightnessFilter: 'unknown' })
	assert.equal(await setBrightness(host, TARGET, 0, 5), true)
	assert.deepEqual(sentValues(host), [1, 'off'])
	assert.ok(host.logs.some(([level]) => level === 'warn'))
})

test('retail lights: anything above 0 is sent as asked', async () => {
	const host = retailHost()
	assert.equal(await setBrightness(host, TARGET, 1, 0), true)
	assert.deepEqual(sentValues(host), [1])
	assert.equal(host.sentOff, 0)
	assert.equal(host.state.mode, 'movie')
})

test('retail lights: a fade up from 1% starts there, and a light that was off is no longer known to be', async () => {
	const host = retailHost({ brightness: 1, mode: 'off' })
	assert.equal(await setBrightness(host, TARGET, 99, 5), true)
	const sent = sentValues(host)
	assert.ok(sent[0] > 1 && sent[0] < 20, `first step ${sent[0]}`)
	assert.equal(sent.at(-1), 99)
	assert.equal(host.sentOff, 0)
	assert.equal(host.state.brightness, 99)
	// The first brightness step switches the light back on, but which effect it returns to is not known
	assert.equal(host.state.mode, 'unknown')
})

test('retail lights: a fade up from a light that was playing keeps its mode', async () => {
	const host = retailHost({ brightness: 20, mode: 'movie' })
	assert.equal(await setBrightness(host, TARGET, 99, 2), true)
	assert.equal(host.state.mode, 'movie')
})

test('retail lights: brightnessFades knows 1% to 0 has nothing to fade', () => {
	assert.equal(brightnessFades(retailHost({ brightness: 50 }), TARGET, 5, 0), true)
	assert.equal(brightnessFades(retailHost({ brightness: 1 }), TARGET, 5, 0), false)
	// Other controllers do send 0, so 1% to 0 is a real fade for them
	assert.equal(
		brightnessFades(fakeHost({ brightness: 1, brightnessFilter: 'enabled' }, 'rest', false), TARGET, 5, 0),
		true,
	)
})

test('retail lights: a relative change that reaches 0 goes dark the same way', async () => {
	const host = retailHost({ brightness: 5 })
	assert.equal(await adjustBrightness(host, TARGET, -10, 0), true)
	assert.deepEqual(sentValues(host), [1, 'off'])
	assert.equal(host.state.mode, 'off')
})

test('retail lights: a relative change that stays above 0 is still sent as a relative change', async () => {
	const host = retailHost({ brightness: 50 })
	assert.equal(await adjustBrightness(host, TARGET, -10, 0), true)
	assert.deepEqual(host.sentBrightness, [{ mode: 'enabled', type: 'R', value: -10 }])
})

test('other controllers still send a brightness of 0 as 0 and never switch off', async () => {
	for (const [kind, zero] of [
		['osc', false],
		['rest', false],
	]) {
		const host = fakeHost({ brightness: 50, brightnessFilter: 'enabled' }, kind, zero)
		assert.equal(await setBrightness(host, TARGET, 0, 0), true)
		assert.deepEqual(host.sentBrightness, [{ mode: 'enabled', type: 'A', value: 0 }])
		assert.equal(host.sentOff, 0)
		assert.equal(host.state.brightness, 0)
	}
})

test('RGBW fade changes the white channel independently and reaches zero', async () => {
	const from = { red: 10, green: 20, blue: 30, white: 255 }
	const to = { ...from, white: 0 }
	const host = fakeHost({ mode: 'color', color: from }, 'rest')
	assert.equal(colorFades(host, TARGET, 1, to), true)
	assert.equal(await setColor(host, TARGET, to, 1), true)
	assert.ok(host.sentColor.length > 1)
	assert.ok(host.sentColor.every((c) => c.red === 10 && c.green === 20 && c.blue === 30))
	assert.deepEqual(host.sentColor.at(-1), to)
	assert.equal(host.state.color.white, 0)
	assert.equal(host.sentColorOptions[0].alreadySolid, false)
	assert.ok(host.sentColorOptions.slice(1).every((o) => o.alreadySolid))
})

test('Companion RGBW action fields reach the controller; Kelvin W is opt-in, other profiles unchanged', async () => {
	const { UpdateActions } = await import('../dist/actions.js')
	const { UpdateFeedbacks } = await import('../dist/feedbacks.js')
	const { kelvinToLightColor, rgbwFromRgb } = await import('../dist/color.js')
	const host = fakeHost({}, 'rest')
	host.deviceFamily = 'consumer'
	host.device = { ledProfile: 'RGBW' }
	host.setActionDefinitions = (defs) => {
		host.actions = defs
	}
	host.setFeedbackDefinitions = (defs) => {
		host.feedbacks = defs
	}
	UpdateActions(host)
	UpdateFeedbacks(host)
	const rgb = { red: 128, green: 64, blue: 32 }
	await host.actions.color_set.callback({ options: { color: 0x804020, white: 16, fade: 0 } })
	assert.deepEqual(host.sentColor.at(-1), { ...rgb, white: 16 })
	assert.equal(host.feedbacks.color_is.callback({ options: { color: 0x804020, white: 16 } }), true)
	assert.equal(host.feedbacks.color_is.callback({ options: { color: 0x804020 } }), false)
	await host.actions.color_set.callback({ options: { color: 0x804020, fade: 0 } })
	assert.deepEqual(host.sentColor.at(-1), { ...rgb, white: 0 }, 'old saved actions clear W')
	const kelvin = kelvinToLightColor(4000, 'RGBW')
	await host.actions.color_temperature.callback({ options: { kelvin: 4000, fade: 0 } })
	assert.deepEqual(host.sentColor.at(-1), { ...kelvin, white: 0 })
	await host.actions.color_temperature.callback({ options: { kelvin: 4000, useWhite: true, fade: 0 } })
	assert.deepEqual(host.sentColor.at(-1), rgbwFromRgb(kelvin))
	for (const [family, profile, kind] of [
		['pro', 'RGBW', 'rest'],
		['pro', 'RGBW', 'osc'],
		['consumer', 'RGB', 'rest'],
		['consumer', 'AWW', 'rest'],
	]) {
		host.deviceFamily = family
		host.device.ledProfile = profile
		host.controller.kind = kind
		await host.actions.color_set.callback({ options: { color: 0x804020, white: 16, fade: 0 } })
		assert.deepEqual(host.sentColor.at(-1), rgb)
		await host.actions.color_temperature.callback({ options: { kelvin: 4000, useWhite: true, fade: 0 } })
		assert.deepEqual(host.sentColor.at(-1), kelvinToLightColor(4000, profile))
	}
})

test('a replacement RGBW fade carries on from the actual last white step', async () => {
	const color = { red: 1, green: 2, blue: 3, white: 0 }
	const host = fakeHost({ mode: 'color', color }, 'rest')
	const slow = setColor(host, TARGET, { ...color, white: 255 }, 5)
	await ticks()
	const reached = host.sentColor.at(-1).white
	assert.ok(reached > 0 && reached < 255)
	const before = host.sentColor.length
	assert.equal(await setColor(host, TARGET, { ...color, white: 0 }, 1), true)
	assert.equal(await slow, false)
	const resumed = host.sentColor.slice(before)
	assert.ok(resumed[0].white > 0 && resumed[0].white < reached)
	assert.deepEqual(resumed.at(-1), color)
})

/** Let a running fade send a few steps before the test acts on it. */
const letFadeRun = async (ticks = 6) => {
	for (let i = 0; i < ticks; i++) await new Promise((resolve) => setImmediate(resolve))
}

test('Lights off on a retail light stops a running brightness fade, which would switch the light back on', async () => {
	const host = retailHost()
	const fade = setBrightness(host, TARGET, 20, 5)
	await letFadeRun()
	cancelFadesForOff(host, TARGET)
	const sentAtOff = host.sentBrightness.length
	assert.ok(sentAtOff > 0, 'the fade had started')
	assert.equal(await fade, false)
	assert.equal(host.sentBrightness.length, sentAtOff, 'no step after Lights off')
})

test('Lights off on a retail light also stops a fade out before it switches the light off itself', async () => {
	const host = retailHost()
	const fade = setBrightness(host, TARGET, 0, 5)
	await letFadeRun()
	cancelFadesForOff(host, TARGET)
	assert.equal(await fade, false)
	assert.equal(host.sentOff, 0)
	assert.equal(host.state.mode, 'movie')
})

test('Lights off leaves a brightness fade running on controllers where brightness does not wake the light', async () => {
	for (const kind of ['osc', 'rest']) {
		const host = fakeHost({ brightness: 99, brightnessFilter: 'enabled' }, kind, false)
		const fade = setBrightness(host, TARGET, 20, 5)
		await letFadeRun()
		cancelFadesForOff(host, TARGET)
		assert.equal(await fade, true, kind)
	}
})

test('Lights off still stops a running color fade', async () => {
	const host = fakeHost({ mode: 'color', color: { red: 0, green: 0, blue: 255 } }, 'osc')
	const fade = setColor(host, TARGET, { red: 255, green: 0, blue: 0 }, 5)
	await letFadeRun()
	cancelFadesForOff(host, TARGET)
	assert.equal(await fade, false)
})

test('retail lights: a fade out replaced while its 1% step is on its way never sends the off command', async () => {
	const host = retailHost({ brightness: 3 })
	let release = () => {}
	host.controller.brightness = async (_target, command) => {
		host.sentBrightness.push(command)
		if (command.value === 1) await new Promise((resolve) => (release = resolve))
		return true
	}
	const fadeOut = setBrightness(host, TARGET, 0, 1)
	await letFadeRun(12)
	assert.deepEqual(sentValues(host).slice(-1), [1], 'the 1% step is waiting for its reply')
	// The user starts a fade back up while that step is still in flight
	host.controller.brightness = async (_target, command) => {
		host.sentBrightness.push(command)
		return true
	}
	const fadeUp = setBrightness(host, TARGET, 80, 1)
	release()
	assert.equal(await fadeOut, false)
	assert.equal(await fadeUp, true)
	assert.equal(host.sentOff, 0)
	assert.equal(host.state.brightness, 80)
})

test('retail lights: an instant change to 0 replaced by a newer brightness before its reply never switches the light off', async () => {
	const host = retailHost()
	let release = () => {}
	host.controller.brightness = async (_target, command) => {
		host.sentBrightness.push(command)
		if (command.value === 1) await new Promise((resolve) => (release = resolve))
		return true
	}
	const first = setBrightness(host, TARGET, 0, 0)
	await letFadeRun(2)
	assert.deepEqual(sentValues(host), [1], 'the 1% step is waiting for its reply')
	host.controller.brightness = async (_target, command) => {
		host.sentBrightness.push(command)
		return true
	}
	const second = setBrightness(host, TARGET, 100, 0)
	release()
	assert.equal(await first, false)
	assert.equal(await second, true)
	assert.deepEqual(sentValues(host), [1, 100])
	assert.equal(host.sentOff, 0)
	assert.equal(host.state.brightness, 100)
	assert.equal(host.state.mode, 'movie')
})

test('retail lights: an instant change to 0 that nothing interrupts still ends with the light off', async () => {
	const host = retailHost()
	assert.equal(await setBrightness(host, TARGET, 0, 0), true)
	assert.deepEqual(sentValues(host), [1, 'off'])
	// The claim is released, so the next fade starts from the level it left
	assert.equal(host.fader.current('brightness:device'), undefined)
})

test('Lights off on a retail light keeps the level its fade had reached, so the next fade starts from there', async () => {
	const host = retailHost({ brightness: 100 })
	const fade = setBrightness(host, TARGET, 0, 5)
	await letFadeRun()
	cancelFadesForOff(host, TARGET)
	assert.equal(await fade, false)
	const reached = host.sentBrightness.at(-1).value
	assert.ok(reached < 100 && reached > 1, `the fade got part of the way (${reached})`)
	assert.equal(host.state.brightness, reached)
	// With polling off the state is all the next fade has to start from
	host.sentBrightness.length = 0
	assert.equal(await setBrightness(host, TARGET, 100, 2), true)
	assert.ok(host.sentBrightness.length > 2, 'it faded up instead of jumping')
	assert.ok(host.sentBrightness[0].value < 100)
})

test('Lights off with no brightness fade running leaves the assumed brightness alone', () => {
	const host = retailHost({ brightness: 42 })
	cancelFadesForOff(host, TARGET)
	assert.equal(host.state.brightness, 42)
})

test('retail lights: a relative brightness change that switches an off light on makes its mode unknown', async () => {
	const host = retailHost({ brightness: 20, mode: 'off' })
	assert.equal(await adjustBrightness(host, TARGET, 10, 0), true)
	assert.deepEqual(host.sentBrightness, [{ mode: 'enabled', type: 'R', value: 10 }])
	assert.equal(host.state.brightness, 30)
	assert.equal(host.state.mode, 'unknown')
})

test('a relative brightness change keeps the mode when the light was on, or when brightness does not wake it', async () => {
	const playing = retailHost({ brightness: 20, mode: 'movie' })
	await adjustBrightness(playing, TARGET, 10, 0)
	assert.equal(playing.state.mode, 'movie')
	const pro = fakeHost({ brightness: 20, brightnessFilter: 'enabled', mode: 'off' }, 'osc', false)
	await adjustBrightness(pro, TARGET, 10, 0)
	assert.equal(pro.state.mode, 'off')
})

test('the brightness filter keeps the level a running fade had reached', async () => {
	const host = retailHost({ brightness: 100 })
	const fade = setBrightness(host, TARGET, 0, 5)
	await letFadeRun()
	const reached = host.sentBrightness.at(-1).value
	assert.ok(reached < 100 && reached > 1, `the fade got part of the way (${reached})`)
	assert.equal(await setBrightnessFilter(host, TARGET, false), true)
	assert.equal(await fade, false)
	assert.deepEqual(host.sentBrightness.at(-1), { mode: 'disabled', type: 'A', value: 100 })
	assert.equal(host.state.brightness, reached)
	assert.equal(host.state.brightnessFilter, 'disabled')
	// With no state read, switching the filter back on restores the level the light held, not the one before the fade
	assert.equal(await setBrightnessFilter(host, TARGET, true), true)
	assert.deepEqual(host.sentBrightness.at(-1), { mode: 'enabled', type: 'A', value: reached })
	assert.equal(host.state.brightnessFilter, 'enabled')
})

test('the brightness filter without a fade uses the assumed brightness, or 100 when it is not known', async () => {
	const known = fakeHost({ brightness: 40, brightnessFilter: 'disabled' }, 'rest', false)
	assert.equal(await setBrightnessFilter(known, TARGET, true), true)
	assert.deepEqual(known.sentBrightness, [{ mode: 'enabled', type: 'A', value: 40 }])
	assert.equal(known.state.brightness, 40)
	const unknown = fakeHost({}, 'rest', false)
	assert.equal(await setBrightnessFilter(unknown, TARGET, true), true)
	assert.deepEqual(unknown.sentBrightness, [{ mode: 'enabled', type: 'A', value: 100 }])
	assert.equal(unknown.state.brightness, null, 'a level that was never known is not made up')
})

test('the brightness filter changes nothing in the state when the command is not sent', async () => {
	const host = fakeHost({ brightness: 40, brightnessFilter: 'enabled' }, 'rest', false)
	host.controller.brightness = async () => false
	assert.equal(await setBrightnessFilter(host, TARGET, false), false)
	assert.equal(host.state.brightnessFilter, 'enabled')
})
