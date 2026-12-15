import test from 'node:test'
import assert from 'node:assert/strict'
import dgram from 'node:dgram'
import { subnetHosts, probeTargets, PROBE, MAX_SWEEP_HOSTS } from '../dist/discovery.js'

// An IPv6 literal on the IPv4 probe socket fails to send immediately, with no DNS lookup involved
const UNSENDABLE_TARGET = '::1'

test('subnetHosts lists every other host in a /24', () => {
	const hosts = subnetHosts('192.168.1.10', '255.255.255.0')
	assert.equal(hosts.length, 253)
	assert.ok(hosts.includes('192.168.1.1') && hosts.includes('192.168.1.254'))
	assert.ok(!hosts.includes('192.168.1.10') && !hosts.includes('192.168.1.0') && !hosts.includes('192.168.1.255'))
})

test('subnetHosts handles a /30 and rejects oversize, public, point-to-point and malformed input', () => {
	assert.deepEqual(subnetHosts('10.0.0.1', '255.255.255.252'), ['10.0.0.2'])
	assert.deepEqual(subnetHosts('10.0.0.1', '255.255.0.0'), [])
	assert.equal(subnetHosts('10.0.0.1', '255.255.252.0').length, MAX_SWEEP_HOSTS - 1)
	assert.deepEqual(subnetHosts('8.8.8.8', '255.255.255.0'), [])
	assert.deepEqual(subnetHosts('172.32.0.5', '255.255.255.0'), [])
	assert.ok(subnetHosts('172.16.5.5', '255.255.255.0').length > 0)
	assert.deepEqual(subnetHosts('10.0.0.1', '255.255.255.255'), [])
	assert.deepEqual(subnetHosts('10.0.0.1', '255.0.255.0'), [])
	assert.deepEqual(subnetHosts('nope', '255.255.255.0'), [])
})

test('probeTargets finds a device reached only by unicast sweep', async () => {
	const device = dgram.createSocket('udp4')
	await new Promise((r) => device.bind(0, '127.0.0.1', r))
	const port = device.address().port
	device.on('message', (msg, rinfo) => {
		if (msg.equals(PROBE))
			device.send(
				Buffer.from([127, 0, 0, 1, 0x4f, 0x4b, ...Buffer.from('Twinkly_ABCDEF\0')]),
				rinfo.port,
				rinfo.address,
			)
	})
	try {
		// The broadcast target is somewhere nobody listens; only the sweep address reaches the device
		const { devices } = await probeTargets(['127.0.0.2'], 400, port, ['127.0.0.1'])
		assert.equal(devices.length, 1)
		assert.equal(devices[0].address, '127.0.0.1')
		assert.equal(devices[0].family, 'consumer')
		assert.equal(devices[0].name, 'Twinkly_ABCDEF')
	} finally {
		device.close()
	}
})

test('probeTargets still finds sweep devices when every broadcast send fails', async () => {
	const device = dgram.createSocket('udp4')
	await new Promise((r) => device.bind(0, '127.0.0.1', r))
	device.on('message', (msg, rinfo) => {
		if (msg.equals(PROBE))
			device.send(
				Buffer.from([127, 0, 0, 1, 0x4f, 0x4b, ...Buffer.from('Twinkly_ABCDEF\0')]),
				rinfo.port,
				rinfo.address,
			)
	})
	try {
		const result = await probeTargets([UNSENDABLE_TARGET], 500, device.address().port, ['127.0.0.1'])
		assert.equal(result.devices.length, 1)
		assert.equal(result.failedTargets.length, 1)
		assert.equal(result.failedTargets[0].target, UNSENDABLE_TARGET)
	} finally {
		device.close()
	}
})
