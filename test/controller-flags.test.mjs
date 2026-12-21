import test from 'node:test'
import assert from 'node:assert/strict'
import { OscController, RestController, ContentCache } from '../dist/controller.js'
import { TwinklyRestClient } from '../dist/rest.js'

const restController = (family) => {
	const client = new TwinklyRestClient('192.0.2.1', { family })
	return new RestController(
		client,
		new ContentCache(client),
		() => {},
		() => {},
	)
}

test('only retail Twinkly lights over REST treat a brightness of 0 as off', () => {
	assert.equal(restController('consumer').zeroBrightnessIsOff, true)
	assert.equal(restController('pro').zeroBrightnessIsOff, false)
	const osc = new OscController({ resolveDeviceId: () => 'TwPRO1', sendCommand: () => true }, () => {})
	assert.equal(osc.zeroBrightnessIsOff, false)
})
