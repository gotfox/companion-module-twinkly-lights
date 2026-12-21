import test from 'node:test'
import assert from 'node:assert/strict'
import { parseGestalt } from '../dist/rest-parse.js'
import { describeLine, ledProfileNote } from '../dist/describe.js'
import { AWW_COLOR_PRESETS, colorToNumber } from '../dist/color.js'
import { UpdateVariableDefinitions, UpdateVariableValues } from '../dist/variables.js'
import { UpdatePresets } from '../dist/presets.js'

const gestaltWith = (profile) =>
	parseGestalt({
		product_code: 'TWPRO1500ETHP',
		device_name: 'Deck',
		group: { mode: 'none', uid: '' },
		device_config: profile === undefined ? undefined : { led_profile: profile },
		result: { code: 1000 },
	})

test('the LED profile comes from device_config.led_profile, upper-cased', () => {
	assert.equal(gestaltWith('AWW').ledProfile, 'AWW')
	assert.equal(gestaltWith('rgb').ledProfile, 'RGB')
	assert.equal(gestaltWith('RGBW').ledProfile, 'RGBW')
})

test('a gestalt without a profile (Twinkly Squares, older firmware) has an empty one', () => {
	assert.equal(gestaltWith(undefined).ledProfile, '')
	assert.equal(gestaltWith(42).ledProfile, '')
})

// A retail Twinkly light (Line, Squares) from /xled/v1/gestalt: the profile is a top-level field
const retailGestaltWith = (profile) =>
	parseGestalt({
		product_code: 'TWL100STW',
		device_name: 'Line',
		fw_family: 'S',
		led_profile: profile,
		number_of_led: 90,
		code: 1000,
	})

test('a retail light reports its LED type at the top level of the gestalt', () => {
	assert.equal(retailGestaltWith('RGB').ledProfile, 'RGB')
	assert.equal(retailGestaltWith('aww').ledProfile, 'AWW')
	assert.equal(retailGestaltWith(undefined).ledProfile, '')
	assert.equal(retailGestaltWith(7).ledProfile, '')
	assert.equal(retailGestaltWith('AWW\u001b[31m\n<x>').ledProfile, 'AWW31MX')
})

test('device_config.led_profile takes precedence over the top-level one', () => {
	const g = parseGestalt({
		product_code: 'TWPRO1500ETHP',
		led_profile: 'RGB',
		device_config: { led_profile: 'AWW' },
		result: { code: 1000 },
	})
	assert.equal(g.ledProfile, 'AWW')
	// An empty or missing device_config falls back to the top-level field
	assert.equal(parseGestalt({ led_profile: 'RGBW', device_config: {}, code: 1000 }).ledProfile, 'RGBW')
})

test('a retail RGB light gets no LED note and the RGB presets only; a retail AWW light is noted and offered both sets', async () => {
	const { colorPresetKinds } = await import('../dist/presets.js')
	assert.doesNotMatch(describeLine(retailGestaltWith('RGB')), /LEDs/)
	assert.equal(ledProfileNote(retailGestaltWith('RGB')), '')
	assert.deepEqual(colorPresetKinds('RGB', 'consumer'), { rgb: true, aww: false })
	assert.match(describeLine(retailGestaltWith('AWW')), /AWW LEDs/)
	assert.match(ledProfileNote(retailGestaltWith('AWW')), /amber.*warm white.*cool white/i)
	assert.deepEqual(colorPresetKinds('AWW', 'consumer'), { rgb: true, aww: true })
})

test('a hostile profile string is stripped to letters and digits', () => {
	assert.equal(gestaltWith('AWW\u001b[31m\n<x>').ledProfile, 'AWW31MX')
})

test('the controller line names the LED type unless it is plain RGB or unknown', () => {
	assert.match(describeLine(gestaltWith('AWW')), /AWW LEDs/)
	assert.match(describeLine(gestaltWith('RGBW')), /RGBW LEDs/)
	assert.doesNotMatch(describeLine(gestaltWith('RGB')), /LEDs/)
	assert.doesNotMatch(describeLine(gestaltWith(undefined)), /LEDs/)
})

test('AWW and RGBW controllers get a note about what color means, RGB and unknown get none', () => {
	assert.match(ledProfileNote(gestaltWith('AWW')), /amber.*warm white.*cool white/i)
	assert.match(ledProfileNote(gestaltWith('RGBW')), /RGBW/)
	assert.equal(ledProfileNote(gestaltWith('RGB')), '')
	assert.equal(ledProfileNote(gestaltWith(undefined)), '')
})

test('the led_profile variable holds the profile, or is empty before the controller is known', () => {
	const values = []
	const defs = []
	const self = (device) => ({
		state: {
			mode: 'off',
			effect: '',
			effectName: '',
			playlistName: '',
			source: 'assumed',
			brightness: null,
			brightnessFilter: '',
			color: null,
		},
		device,
		deviceFamily: 'pro',
		defaultDeviceId: () => 'TwPRO304950a00f05',
		setVariableValues: (v) => values.push(v),
		setVariableDefinitions: (d) => defs.push(d),
	})
	UpdateVariableDefinitions(self(null))
	assert.ok('led_profile' in defs[0])
	UpdateVariableValues(self(gestaltWith('AWW')))
	UpdateVariableValues(self(null))
	assert.equal(values[0].led_profile, 'AWW')
	assert.equal(values[1].led_profile, '')
})

test('the AWW presets map amber, warm white and cool white onto red, green and blue', () => {
	const byId = Object.fromEntries(AWW_COLOR_PRESETS.map((p) => [p.id, p.color]))
	assert.deepEqual(byId.aww_amber, { red: 255, green: 0, blue: 0 })
	assert.deepEqual(byId.aww_warm_white, { red: 0, green: 255, blue: 0 })
	assert.deepEqual(byId.aww_cool_white, { red: 0, green: 0, blue: 255 })
	assert.deepEqual(byId.aww_neutral_white, { red: 0, green: 255, blue: 110 })
})

test('AWW presets are buttons that send their color and show a separate display color', () => {
	let built
	UpdatePresets({ content: undefined, setPresetDefinitions: (_s, presets) => (built = presets) })
	for (const p of AWW_COLOR_PRESETS) {
		const preset = built[p.id]
		assert.ok(preset, `${p.id} exists as a preset`)
		assert.equal(preset.steps[0].down[0].options.color, colorToNumber(p.color))
		assert.equal(preset.style.bgcolor, colorToNumber(p.display))
	}
	const ids = AWW_COLOR_PRESETS.map((p) => p.id)
	assert.equal(new Set(ids).size, ids.length)
})

const sectionsFor = (device, deviceFamily) => {
	let structure
	let built
	UpdatePresets({
		content: undefined,
		device,
		deviceFamily,
		setPresetDefinitions: (s, presets) => {
			structure = s
			built = presets
		},
	})
	const ids = structure.map((section) => section.id)
	return {
		rgb: ids.includes('colors') && 'color_red' in built,
		aww: ids.includes('aww_colors') && 'aww_amber' in built,
		strayRgb: !ids.includes('colors') && 'color_red' in built,
		strayAww: !ids.includes('aww_colors') && 'aww_amber' in built,
	}
}

test('an AWW controller gets the AWW presets and not the RGB ones', () => {
	assert.deepEqual(sectionsFor(gestaltWith('AWW'), 'pro'), { rgb: false, aww: true, strayRgb: false, strayAww: false })
})

test('RGB, RGBW and Twinkly (Squares) controllers get the RGB presets and not the AWW ones', () => {
	const rgbOnly = { rgb: true, aww: false, strayRgb: false, strayAww: false }
	assert.deepEqual(sectionsFor(gestaltWith('RGB'), 'pro'), rgbOnly)
	assert.deepEqual(sectionsFor(gestaltWith('RGBW'), 'pro'), rgbOnly)
	assert.deepEqual(sectionsFor(gestaltWith(undefined), 'consumer'), rgbOnly)
})

test('before the controller is known, both sets are offered', () => {
	assert.deepEqual(sectionsFor(null, null), { rgb: true, aww: true, strayRgb: false, strayAww: false })
	assert.deepEqual(sectionsFor(gestaltWith(undefined), 'pro'), {
		rgb: true,
		aww: true,
		strayRgb: false,
		strayAww: false,
	})
})

test('a profile the module does not recognise offers both preset sets instead of guessing', () => {
	const both = { rgb: true, aww: true, strayRgb: false, strayAww: false }
	assert.deepEqual(sectionsFor(gestaltWith('AWW2'), 'pro'), both)
	assert.deepEqual(sectionsFor(gestaltWith('RGBCW'), 'pro'), both)
})

test('AWW on a Twinkly (consumer) light is not assumed to map like Pro, so both sets are offered', () => {
	assert.deepEqual(sectionsFor(gestaltWith('AWW'), 'consumer'), {
		rgb: true,
		aww: true,
		strayRgb: false,
		strayAww: false,
	})
})

test('every preset has its own name, so the AWW and RGB sets cannot be confused when both are shown', () => {
	let built
	UpdatePresets({
		content: undefined,
		device: null,
		deviceFamily: null,
		setPresetDefinitions: (_s, presets) => (built = presets),
	})
	const names = Object.values(built).map((p) => p.name)
	assert.equal(new Set(names).size, names.length)
	assert.equal(built.aww_warm_white.name, 'Color: AWW Warm white')
})

test('the description line says how many lights, bytes per light and frame rate, when reported', () => {
	const g = (extra) =>
		parseGestalt({
			product_code: 'TW1',
			device_name: 'Tree',
			group: { mode: 'none', uid: '' },
			result: { code: 1000 },
			...extra,
		})
	assert.match(
		describeLine(g({ number_of_led: 400, bytes_per_led: 3, frame_rate: 25 })),
		/, 400 lights \(3 bytes each, 25 fps\), OSC/,
	)
	assert.match(describeLine(g({ number_of_led: 1500 })), /, 1500 lights, OSC/)
	assert.match(describeLine(g({ frame_rate: 12 })), /, 12 fps, OSC/)
	assert.doesNotMatch(describeLine(g({})), /lights|fps|bytes/)
	assert.match(describeLine(g({ number_of_led: 'many', bytes_per_led: null })), /^"Tree" TW1, not in a group, OSC/)
})

test('Kelvin warm white: RGB strings get a warm-to-cool color tuned for pixels', async () => {
	const { kelvinToLightColor, kelvinToDisplayRgb, clampKelvin, MIN_KELVIN, MAX_KELVIN } =
		await import('../dist/color.js')
	const warm = kelvinToLightColor(2700, 'RGB')
	const cool = kelvinToLightColor(6500, 'RGB')
	assert.ok(warm.red === 255 && warm.green < 120 && warm.blue < 40, JSON.stringify(warm))
	// 6500 K is daylight: close to plain white, a little warmer than the blue-tinted Cool white preset
	assert.ok(cool.red === 255 && cool.green > 230 && cool.blue > 230, JSON.stringify(cool))
	// out-of-range values are held at the top of the range
	assert.deepEqual(kelvinToDisplayRgb(9000), kelvinToDisplayRgb(6500))
	assert.deepEqual(kelvinToDisplayRgb(6500), { red: 255, green: 254, blue: 250 })
	// the by-eye presets were tuned to about the same curve: 3000 K is close to the Warm white preset
	const preset = kelvinToLightColor(3000, 'RGBW')
	assert.ok(Math.abs(preset.green - 110) < 40 && Math.abs(preset.blue - 30) < 30, JSON.stringify(preset))
	assert.deepEqual(kelvinToLightColor(2700, 'RGBW'), warm)
	assert.deepEqual(kelvinToLightColor(2700, ''), warm)
	assert.equal(clampKelvin(100), MIN_KELVIN)
	assert.equal(clampKelvin(99999), MAX_KELVIN)
	assert.equal(clampKelvin(NaN), 2700)
})

test('Kelvin warm white: AWW strings go amber, warm white, cool white', async () => {
	const { kelvinToLightColor } = await import('../dist/color.js')
	assert.deepEqual(kelvinToLightColor(2000, 'AWW'), { red: 255, green: 0, blue: 0 })
	assert.deepEqual(kelvinToLightColor(2700, 'AWW'), { red: 0, green: 255, blue: 0 })
	assert.deepEqual(kelvinToLightColor(6500, 'AWW'), { red: 0, green: 0, blue: 255 })
})

test('Kelvin warm white: AWW crossfades between neighbouring LEDs', async () => {
	const { kelvinToLightColor } = await import('../dist/color.js')
	// Halfway between amber and warm white, and between warm and cool white: half and half of each
	assert.deepEqual(kelvinToLightColor(2350, 'AWW'), { red: 128, green: 128, blue: 0 })
	assert.deepEqual(kelvinToLightColor(4600, 'AWW'), { red: 0, green: 128, blue: 128 })
	// A quarter of the way from warm to cool white: three parts warm, one part cool
	assert.deepEqual(kelvinToLightColor(3650, 'AWW'), { red: 0, green: 191, blue: 64 })
})

test('Kelvin warm white: AWW keeps the total light steady, so every temperature is as bright as the next', async () => {
	const { kelvinToLightColor, MIN_KELVIN, MAX_KELVIN } = await import('../dist/color.js')
	for (let k = MIN_KELVIN; k <= MAX_KELVIN; k += 50) {
		const { red, green, blue } = kelvinToLightColor(k, 'AWW')
		const total = red + green + blue
		// The LED drives of the two LEDs in use always add up to full, give or take rounding
		assert.ok(Math.abs(total - 255) <= 1, `${k} K adds up to ${total}`)
	}
})

test('Kelvin warm white: AWW never lights amber and cool white together, and runs smoothly', async () => {
	const { kelvinToLightColor, MIN_KELVIN, MAX_KELVIN } = await import('../dist/color.js')
	let prev = kelvinToLightColor(MIN_KELVIN, 'AWW')
	for (let k = MIN_KELVIN; k <= MAX_KELVIN; k += 50) {
		const c = kelvinToLightColor(k, 'AWW')
		assert.ok(c.red === 0 || c.blue === 0, `${k} K lights amber and cool white together: ${JSON.stringify(c)}`)
		// Moving warmer to cooler: amber only falls, cool white only rises
		assert.ok(c.red <= prev.red && c.blue >= prev.blue, `${k} K moves the wrong way: ${JSON.stringify(c)}`)
		prev = c
	}
})
