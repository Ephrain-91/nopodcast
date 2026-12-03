import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const Tree = require('../src/tree.js');

function element(parent) {
  return { nodeType: 1, parentNode: parent || null };
}

function text(parent) {
  return { nodeType: 3, parentNode: parent || null };
}

test('pickRoots conserva el contenedor y descarta sus descendientes pendientes', () => {
  const parent = element();
  const child = element(parent);
  const grandchild = text(child);

  assert.deepEqual(Tree.pickRoots([parent, child, grandchild]), [parent]);
});

test('pickRoots conserva hermanos y nodos sin relación', () => {
  const parent = element();
  const first = element(parent);
  const second = element(parent);
  const other = element();

  assert.deepEqual(Tree.pickRoots([first, second, other]), [first, second, other]);
});

test('pickRoots conserva un nodo de texto cuyo padre no está en el lote', () => {
  const parent = element();
  const node = text(parent);

  assert.deepEqual(Tree.pickRoots([node]), [node]);
});

test('pickRoots descarta un nodo de texto cubierto por un elemento pendiente', () => {
  const parent = element();
  const node = text(parent);

  assert.deepEqual(Tree.pickRoots([parent, node]), [parent]);
});

test('pickRoots recorre ancestros intermedios', () => {
  const root = element();
  const middle = element(root);
  const leaf = element(middle);

  assert.deepEqual(Tree.pickRoots([root, leaf]), [root]);
});

test('pickRoots solo trata elementos como contenedores', () => {
  const fragment = { nodeType: 11, parentNode: null };
  const child = element(fragment);

  assert.deepEqual(Tree.pickRoots([fragment, child]), [fragment, child]);
});

test('pickRoots conserva el orden de entrada', () => {
  const first = element();
  const second = element();
  const third = element();

  assert.deepEqual(Tree.pickRoots([third, first, second]), [
    third,
    first,
    second,
  ]);
});

test('pickRoots maneja lotes vacíos o inválidos', () => {
  assert.deepEqual(Tree.pickRoots([]), []);
  assert.deepEqual(Tree.pickRoots(null), []);
});
