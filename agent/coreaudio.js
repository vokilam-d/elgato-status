// Minimal CoreAudio bindings (via koffi) to find an input device by name and read its mute flag.
// No compiler needed: koffi ships prebuilt binaries.

const koffi = require('koffi');

const CA = koffi.load('/System/Library/Frameworks/CoreAudio.framework/CoreAudio');
const CF = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');

const fourCC = (s) =>
  ((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3)) >>> 0;

const kAudioObjectSystemObject = 1;
const kAudioHardwarePropertyDevices = fourCC('dev#');
const kAudioObjectPropertyName = fourCC('lnam');
const kAudioDevicePropertyStreams = fourCC('stm#');
const kAudioDevicePropertyMute = fourCC('mute');
const kAudioObjectPropertyScopeGlobal = fourCC('glob');
const kAudioObjectPropertyScopeInput = fourCC('inpt');
const kAudioObjectPropertyElementMain = 0;
const kCFStringEncodingUTF8 = 0x08000100;

const AudioObjectPropertyAddress = koffi.struct('AudioObjectPropertyAddress', {
  mSelector: 'uint32_t',
  mScope: 'uint32_t',
  mElement: 'uint32_t',
});

const GetPropertyDataSize = CA.func(
  'int32_t AudioObjectGetPropertyDataSize(uint32_t id, const AudioObjectPropertyAddress *addr, ' +
    'uint32_t qualSize, const void *qual, _Out_ uint32_t *outSize)'
);
const GetPropertyData = CA.func(
  'int32_t AudioObjectGetPropertyData(uint32_t id, const AudioObjectPropertyAddress *addr, ' +
    'uint32_t qualSize, const void *qual, _Inout_ uint32_t *ioSize, void *outData)'
);
// Same C function, declared with the output as a pointer, for properties that return a CFStringRef.
const GetPropertyPtr = CA.func(
  'AudioObjectGetPropertyData',
  'int32_t',
  ['uint32_t', koffi.pointer(AudioObjectPropertyAddress), 'uint32_t', 'void *', koffi.inout(koffi.pointer('uint32_t')), koffi.out(koffi.pointer('void *'))]
);
const CFStringGetCString = CF.func('bool CFStringGetCString(void *str, void *buf, long size, uint32_t enc)');
const CFRelease = CF.func('void CFRelease(void *obj)');

const addr = (selector, scope = kAudioObjectPropertyScopeGlobal) => ({
  mSelector: selector,
  mScope: scope,
  mElement: kAudioObjectPropertyElementMain,
});

function dataSize(id, address) {
  const size = [0];
  const err = GetPropertyDataSize(id, address, 0, null, size);
  return err === 0 ? size[0] : -1;
}

function listDeviceIds() {
  const a = addr(kAudioHardwarePropertyDevices);
  const size = dataSize(kAudioObjectSystemObject, a);
  if (size <= 0) return [];
  const buf = Buffer.alloc(size);
  const io = [size];
  if (GetPropertyData(kAudioObjectSystemObject, a, 0, null, io, buf) !== 0) return [];
  const ids = [];
  for (let i = 0; i + 4 <= io[0]; i += 4) ids.push(buf.readUInt32LE(i));
  return ids;
}

function deviceName(id) {
  const io = [8];
  const out = [null];
  if (GetPropertyPtr(id, addr(kAudioObjectPropertyName), 0, null, io, out) !== 0 || !out[0]) return null;
  const buf = Buffer.alloc(512);
  const ok = CFStringGetCString(out[0], buf, buf.length, kCFStringEncodingUTF8);
  CFRelease(out[0]);
  return ok ? buf.toString('utf8', 0, buf.indexOf(0)) : null;
}

function hasInput(id) {
  return dataSize(id, addr(kAudioDevicePropertyStreams, kAudioObjectPropertyScopeInput)) > 0;
}

/** Returns { id, name } of the first input device whose name starts with `prefix`, or null. */
function findInputDevice(prefix) {
  for (const id of listDeviceIds()) {
    const name = deviceName(id);
    if (name && name.startsWith(prefix) && hasInput(id)) return { id, name };
  }
  return null;
}

/** Returns true (muted), false (unmuted), or null if the read failed (device gone, ID changed). */
function readInputMute(id) {
  const buf = Buffer.alloc(4);
  const io = [4];
  const err = GetPropertyData(id, addr(kAudioDevicePropertyMute, kAudioObjectPropertyScopeInput), 0, null, io, buf);
  if (err !== 0) return null;
  return buf.readUInt32LE(0) !== 0;
}

/** All devices with their names and whether they have input (for diagnostics). */
function listDevices() {
  return listDeviceIds().map((id) => ({ id, name: deviceName(id), input: hasInput(id) }));
}

module.exports = { findInputDevice, readInputMute, listDevices };
