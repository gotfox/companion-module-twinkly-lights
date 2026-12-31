import test from 'node:test'
import assert from 'node:assert/strict'
import { effectMatches } from '../dist/feedbacks.js'

const movies = [
	{ handle: 7, name: 'Liquified', uuid: 'AAAA-1' },
	{ handle: 8, name: 'Rotor', uuid: 'AAAA-2' },
]
const playing = { mode: 'movie', source: 'controller', effect: '7', effectName: 'Liquified' }

test('the effect feedback matches by handle, name or UUID', () => {
	assert.equal(effectMatches(playing, movies, '7'), true)
	assert.equal(effectMatches(playing, movies, ' liquified '), true)
	assert.equal(
		effectMatches(playing, movies, 'aaaa-1'),
		true,
		'a known effect is found by its UUID although the state holds its handle',
	)
	assert.equal(effectMatches(playing, movies, 'AAAA-2'), false)
	assert.equal(effectMatches(playing, movies, '8'), false)
	assert.equal(effectMatches(playing, movies, ''), false)
})

test('the effect feedback matches the UUID kept in the state when the effect is not in the list', () => {
	const unknown = { ...playing, effect: 'NEW-UUID', effectName: '' }
	assert.equal(effectMatches(unknown, movies, 'new-uuid'), true)
	assert.equal(effectMatches(unknown, [], 'new-uuid'), true)
})

test('the effect feedback is false unless an effect is playing', () => {
	assert.equal(effectMatches({ ...playing, mode: 'off' }, movies, '7'), false)
	assert.equal(effectMatches({ ...playing, mode: 'color' }, movies, '7'), false)
	assert.equal(
		effectMatches({ ...playing, mode: 'playlist' }, movies, '7'),
		true,
		'a playlist counts when state is read',
	)
	assert.equal(effectMatches({ ...playing, mode: 'playlist', source: 'assumed' }, movies, '7'), false)
})
