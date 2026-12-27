'use strict';

const assert = require('assert');
const fs = require('fs');
const plugin = require('..');

// The CI matrix includes Node 10 and 12, which predate node:test.
function it(description, test){
	test();
	console.log('ok - ' + description);
}

function init(config){
	const app = {
		config: {rethinkdb: config},
		errorCode: code => new Error(code)
	};
	const calls = [];
	plugin.exports(app, error => calls.push(error));
	return {r: app.r, calls};
}

function pooled(requireConnection){
	// A zero per-server buffer prevents the driver from opening any connections.
	const {r, calls} = init({servers: [{buffer: 0}], silent: true, requireConnection});
	return {master: r.getPoolMaster(), calls};
}

it('should expose the driver immediately when pooling is disabled', () => {
	const {r, calls} = init({pool: false, requireConnection: true});
	assert.strictEqual(typeof r.table, 'function');
	assert.deepStrictEqual(calls, [undefined]);
});

it('should load SSL files without replacing other SSL options', () => {
	const server = {ssl_files: {ca: __filename}, ssl: {servername: 'example.org'}};
	init({pool: false, servers: [server]});
	assert.strictEqual(server.ssl.ca, fs.readFileSync(__filename, 'utf8'));
	assert.strictEqual(server.ssl.servername, 'example.org');
});

it('should wait for the first available connection and only initialize once', () => {
	const {master, calls} = pooled(true);
	master.emit('available-size', 0);
	assert.deepStrictEqual(calls, []);
	master.emit('available-size', 1);
	assert.deepStrictEqual(calls, [undefined]);
	master.emit('available-size', 2);
	master.emit('healthy', false);
	assert.deepStrictEqual(calls, [undefined]);
});

it('should report an unhealthy pool when a connection is required', () => {
	const {master, calls} = pooled(true);
	master.emit('healthy', false);
	assert.strictEqual(calls.length, 1);
	assert.strictEqual(calls[0].message, 'rethinkdb.failed_to_connect');
});

it('should initialize immediately when a connection is optional', () => {
	const {master, calls} = pooled(false);
	assert.deepStrictEqual(calls, [undefined]);
	master.emit('healthy', false);
	master.emit('available-size', 1);
	assert.deepStrictEqual(calls, [undefined]);
});
