// Run with:  cd tests/rules && firebase emulators:exec --only firestore,storage "node --test rules.test.mjs"   (see docs/SETUP.md)
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { test, before, after } from 'node:test';
import { setDoc, getDoc, doc } from 'firebase/firestore';
import { ref, uploadBytes, getBytes } from 'firebase/storage';

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'zenkraft-rules-test',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
    storage: { rules: readFileSync(new URL('../../storage.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 9199 } });
});
after(async () => { await env?.cleanup(); });

const alice = () => env.authenticatedContext('alice').firestore(), bob = () => env.authenticatedContext('bob').firestore(), anon = () => env.unauthenticatedContext().firestore();

test('owner can read and write their own plans, nested data included', async () => {
  await assertSucceeds(setDoc(doc(alice(), 'users/alice/plans/p1'), { title: 'x' }));
  await assertSucceeds(setDoc(doc(alice(), 'users/alice/plans/p1/data/learner'), { v: 1 }));
  await assertSucceeds(getDoc(doc(alice(), 'users/alice/plans/p1')));
});
test('another signed-in user cannot read or write it', async () => {
  await assertFails(getDoc(doc(bob(), 'users/alice/plans/p1')));
  await assertFails(setDoc(doc(bob(), 'users/alice/plans/p1'), { title: 'hijack' }));
  await assertFails(setDoc(doc(bob(), 'users/alice/plans/p1/data/chat'), { m: 1 }));
});
test('signed-out visitors get nothing', async () => {
  await assertFails(getDoc(doc(anon(), 'users/alice/plans/p1')));
  await assertFails(setDoc(doc(anon(), 'users/alice/plans/p2'), { a: 1 }));
});
test('nothing outside users/{uid} is readable or writable', async () => {
  await assertFails(setDoc(doc(alice(), 'public/x'), { a: 1 }));
  await assertFails(getDoc(doc(alice(), 'users/bob')));
});
const st = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).storage();
test('storage: owner can upload under their own uploads folder', async () => {
  await assertSucceeds(uploadBytes(ref(st('alice'), 'users/alice/uploads/a.pdf'), new Uint8Array([1, 2, 3]), { contentType: 'application/pdf' }));
  await assertSucceeds(getBytes(ref(st('alice'), 'users/alice/uploads/a.pdf')));
});
test('storage: others and signed-out users cannot read or write it', async () => {
  await assertFails(getBytes(ref(st('bob'), 'users/alice/uploads/a.pdf')));
  await assertFails(uploadBytes(ref(st('bob'), 'users/alice/uploads/b.pdf'), new Uint8Array([1])));
  await assertFails(getBytes(ref(st(null), 'users/alice/uploads/a.pdf')));
});
test('storage: paths outside uploads are closed, and oversized files are refused', async () => {
  await assertFails(uploadBytes(ref(st('alice'), 'users/alice/other/a.bin'), new Uint8Array([1])));
  await assertFails(uploadBytes(ref(st('alice'), 'users/alice/uploads/big.bin'), new Uint8Array(26 * 1024 * 1024)));
});
