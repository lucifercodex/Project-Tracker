'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { toOpenUrl } = require('../public/output-path');

test('keeps HTTP and HTTPS shared links openable', () => {
  assert.equal(toOpenUrl('https://share.example.com/folder?id=1'), 'https://share.example.com/folder?id=1');
  assert.equal(toOpenUrl('http://nas-web.local/output'), 'http://nas-web.local/output');
});

test('translates Windows UNC and drive paths into file URLs', () => {
  assert.equal(toOpenUrl('\\\\NAS01\\Projects\\PRJ 01\\Output'), 'file://NAS01/Projects/PRJ%2001/Output');
  assert.equal(toOpenUrl('Z:\\Project Files\\Output'), 'file:///Z:/Project%20Files/Output');
});

test('handles absolute POSIX and existing file URLs', () => {
  assert.equal(toOpenUrl('/mnt/shared/Project Files'), 'file:///mnt/shared/Project%20Files');
  assert.equal(toOpenUrl('file:///C:/Projects/Output'), 'file:///C:/Projects/Output');
});

test('rejects empty, relative, script and credential-bearing URLs', () => {
  assert.equal(toOpenUrl(''), '');
  assert.equal(toOpenUrl('   '), '');
  assert.equal(toOpenUrl('relative/folder'), '');
  assert.equal(toOpenUrl('javascript:alert(1)'), '');
  assert.equal(toOpenUrl('https://user:pass@example.com/secret'), '');
  assert.equal(toOpenUrl('\\\\NAS01'), '');
});
