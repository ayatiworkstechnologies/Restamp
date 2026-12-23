import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stageRoleDeps, applyRoleImports, stageApiClient } from './lib/stageRoleDeps.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SHARED_API = join(ROOT, '..', 'src', 'shared', 'api');
const OWNER_API = join(ROOT, '..', 'src', 'features', 'owner', 'api');
const SCREEN = join(ROOT, '..', 'src', 'features', 'owner', 'screens', 'OwnerAddPropertyScreen.js');

const tmp = mkdtempSync(join(tmpdir(), 'owner-edit-photos-'));
stageRoleDeps(tmp);
copyFileSync(join(OWNER_API, 'owner.js'), join(tmp, 'owner.js'));
stageApiClient(tmp);
copyFileSync(join(SHARED_API, 'mappers.js'), join(tmp, 'mappers.js'));
writeFileSync(
  join(tmp, 'owner.js'),
  readFileSync(join(tmp, 'owner.js'), 'utf8')
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"'),
);
applyRoleImports(tmp, ['owner.js']);

const { buildUpdatePayload, normalizeUploadFile, MAX_UPLOAD_BYTES } = await import(pathToFileURL(join(tmp, 'owner.js')).href);

const baseProperty = {
  title: '2 BHK Apartment',
  lookingTo: 'Rent',
  category: 'Residential',
  propertyType: 'Apartment',
  bhk: '2 BHK',
  city: 'Chennai',
  district: 'Chennai',
  locality: 'Anna Nagar',
  pincode: '600040',
  price: 25000,
  bedrooms: '2',
  bathrooms: '2',
  carpetArea: '1200 sq.ft',
  description: 'Spacious flat near park.',
  photosExpected: 2,
  images: ['http://127.0.0.1:8000/media/4318/old.jpg'],
  photos: [
    { url: 'http://127.0.0.1:8000/media/4318/old.jpg', category: 'Living Room' },
    { url: 'file:///cache/new.jpg', category: 'Bedroom' },
  ],
};

// 1. Deferred media end-state keeps existing DB photos untouched before uploads succeed
const deferred = buildUpdatePayload(baseProperty, { omitMediaEndState: true });
assert.equal('images' in deferred, false, 'omitMediaEndState must omit images');
assert.equal('photos' in deferred, false, 'omitMediaEndState must omit photos');
assert.equal('photos_expected' in deferred, false, 'omitMediaEndState must omit photos_expected');
assert.equal('posted_as' in deferred, false, 'posted_as remains immutable on PATCH');

// 2. Replacing all remote photos with a new local upload must NOT wipe DB photos early
const allRemoved = buildUpdatePayload({ ...baseProperty, images: [], photos: [{ url: 'file:///cache/new.jpg', category: 'Bedroom' }] }, { omitMediaEndState: true });
assert.equal('images' in allRemoved, false);
assert.equal('photos' in allRemoved, false);

// 3. Regular edit with no pending local uploads still sends photos end-state
const regular = buildUpdatePayload(baseProperty);
assert.equal(regular.photos.length, 1);
assert.equal(regular.photos_expected, 2);

// 4. Image validation & 1 MB per-photo limit rules
assert.equal(MAX_UPLOAD_BYTES, 1024 * 1024, 'Mobile MAX_UPLOAD_BYTES must be exactly 1 MB');
assert.deepEqual(normalizeUploadFile({ name: 'pic.jpg', type: 'image/jpg', size: 1024 }), { name: 'pic.jpg', type: 'image/jpeg' });
assert.deepEqual(normalizeUploadFile({ name: 'exact.jpg', type: 'image/jpeg', size: 1024 * 1024 }), { name: 'exact.jpg', type: 'image/jpeg' });
assert.throws(() => normalizeUploadFile({ name: 'big.jpg', type: 'image/jpeg', size: 1024 * 1024 + 1 }), /1 MB or smaller/);
assert.throws(() => normalizeUploadFile({ name: 'bad.jfif', type: 'image/jpeg', size: 1024 }), /Unsupported image format/);
assert.throws(() => normalizeUploadFile({ name: 'bad.heic', type: 'image/heic', size: 1024 }), /Unsupported image format/);
assert.throws(() => normalizeUploadFile({ name: 'bad.jpg', type: 'image/svg+xml', size: 1024 }), /Unsupported image format/);

// 5. Screen wiring guards (including safe 20-photo replacement)
const screenSrc = readFileSync(SCREEN, 'utf8');
assert.ok(screenSrc.includes('omitMediaEndState: hasDeferredMedia'), 'Initial edit PATCH must defer media deletion while uploads are pending');
assert.ok(screenSrc.includes('editUploadedByIdRef.current'), 'Edit retry must preserve previously uploaded photo URLs');
assert.ok(screenSrc.includes('removedRemoteMediaIdsRef.current'), 'Removed remote media ids must be tracked for safe replacement');
assert.ok(screenSrc.includes('replaceMediaId,'), 'Upload must pass replaceMediaId at the 20-photo cap');
assert.ok(screenSrc.includes('const updateOk = await handleUpdateProperty('), 'handlePublishProperty must check handleUpdateProperty return value');
assert.ok(screenSrc.includes('if (!updateOk) {'), 'Failed edit upload/confirm must keep Owner on Review');

console.log('owner-edit-photos.test.mjs (mobile): all assertions passed');
