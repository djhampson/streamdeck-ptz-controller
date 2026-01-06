# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is an Elgato Stream Deck plugin for controlling Yealink UVC86 PTZ (Pan-Tilt-Zoom) cameras via USB. The plugin uses UVC (USB Video Class) control transfers to send pan/tilt/zoom commands without interfering with video streaming. **Supports multiple cameras simultaneously** - each Stream Deck button can control a different camera. Built using TypeScript and the official Elgato Stream Deck SDK (`@elgato/streamdeck`).

**Target Camera**: Yealink UVC86 (VID: 0x6993, PID: 0xB050)
**Protocol**: UVC control transfers via libusb (Node.js `usb` package)
**Multi-Camera**: YES - supports controlling multiple cameras from one Stream Deck
**OBS Compatible**: Camera control works without disrupting video streaming to OBS/vMix
**Reference Implementation**: [yealink-ptz-cli-macos](https://github.com/djhampson/yealink-ptz-cli-macos)

## Build Commands

```bash
# Build the plugin
npm run build

# Watch mode with auto-restart on changes
npm run watch
```

The watch command automatically triggers `streamdeck restart com.djhampson.ptz-controller` when changes are detected, requiring the Elgato Stream Deck CLI to be installed.

## Architecture

### Project Structure

- **`src/`**: TypeScript source code
  - **`plugin.ts`**: Entry point - registers actions and connects to Stream Deck
  - **`actions/`**: Action implementations (e.g., `increment-counter.ts`)
- **`com.djhampson.ptz-controller.sdPlugin/`**: Stream Deck plugin directory
  - **`manifest.json`**: Plugin metadata and action definitions
  - **`bin/`**: Compiled JavaScript output (gitignored)
  - **`ui/`**: Property inspector HTML files for action settings
  - **`imgs/`**: Plugin icons and action images
  - **`logs/`**: Runtime logs (gitignored)

### Build Process

Rollup bundles TypeScript source from `src/plugin.ts` into `com.djhampson.ptz-controller.sdPlugin/bin/plugin.js`:

- TypeScript compilation with source maps in watch mode
- **CommonJS output format** (required for native USB module compatibility)
- Node module resolution with CommonJS plugin
- Terser minification in production builds

### Stream Deck SDK Integration

The plugin uses the decorator-based Elgato SDK:

1. Actions are defined as classes extending `SingletonAction` (for single-instance actions)
2. The `@action` decorator registers the action with its UUID from manifest.json
3. Event handlers override base class methods:
   - `onWillAppear()`: Initialize visual state when action becomes visible
   - `onKeyDown()`: Handle button press events
   - `onKeyUp()`, `onDialRotate()`, etc. for other interactions

Settings are persisted automatically via `ev.action.setSettings()` and retrieved from `ev.payload.settings`.

### Manifest and UUID Correlation

Each action must have:
- A UUID in `manifest.json` (e.g., `"com.djhampson.ptz-controller.increment"`)
- A matching UUID in the `@action` decorator
- An entry in the manifest's `Actions` array with configuration

The plugin UUID is `com.djhampson.ptz-controller`.

### Property Inspector

HTML files in `ui/` provide settings interfaces using `sdpi-components` (https://sdpi-components.dev/):
- Use declarative components like `<sdpi-range>`, `<sdpi-textfield>`, etc.
- Settings bind automatically via the `setting="settingName"` attribute
- No JavaScript required for simple forms

## Development Workflow

1. Make changes to TypeScript source in `src/`
2. Run `npm run watch` to build and auto-restart the plugin
3. Use VSCode's "Attach to Plugin" debug configuration to attach debugger
4. Check logs in `com.djhampson.ptz-controller.sdPlugin/logs/` for runtime debugging

## Technical Details

- **Node.js version**: 20 (specified in manifest.json)
- **Stream Deck SDK**: Version 3, requires Stream Deck software 6.9+
- **TypeScript config**: ES2022 modules with Bundler resolution
- **Logger level**: Set to "trace" in plugin.ts for verbose message logging

## USB/UVC Camera Control

### USB Library Setup
Install the Node.js USB library (libusb bindings):
```bash
npm install usb
```

### UVC Control Transfer Protocol

**Device Identification:**
- Vendor ID: `0x6993`
- Product ID: `0xB050` (Yealink UVC86)

**Control Transfer Parameters:**
- Interface: `1` (UVC control interface)
- wIndex: `0x0100` (interface 1 << 8)
- Timeout: `10000` ms

**Request Types:**
- GET_CUR (read): `requestType=0xA1, request=0x81`
- SET_CUR (write): `requestType=0x21, request=0x01`

**Control Selectors (wValue):**
- Pan/Tilt: `0x0D00`
- Zoom: `0x0B00`

### Data Encoding

**Pan/Tilt (8 bytes):**
- Two int32 values in little-endian format
- Values in arc-seconds (degrees × 3600)
- Bytes 0-3: Pan position
- Bytes 4-7: Tilt position

```typescript
// Write pan/tilt
const buffer = Buffer.alloc(8);
buffer.writeInt32LE(Math.round(panDegrees * 3600), 0);
buffer.writeInt32LE(Math.round(tiltDegrees * 3600), 4);

// Read pan/tilt
const panDegrees = buffer.readInt32LE(0) / 3600;
const tiltDegrees = buffer.readInt32LE(4) / 3600;
```

**Zoom (2 bytes):**
- uint16 in little-endian format
- Percentage value 0-100

```typescript
// Write zoom
const buffer = Buffer.alloc(2);
buffer.writeUInt16LE(Math.min(100, Math.max(0, zoomPercent)), 0);

// Read zoom
const zoomPercent = buffer.readUInt16LE(0);
```

### Multi-Camera Architecture

**Camera Identification:**
```typescript
// Generate unique camera ID from USB location
const cameraId = `bus-${device.busNumber}-device-${device.deviceAddress}`;

// Or use serial number if available
const cameraId = `serial-${device.deviceDescriptor.iSerialNumber}`;
```

**Device Registry Pattern:**
```typescript
interface CameraInfo {
  device: usb.Device;
  cameraId: string;
  friendlyName: string;  // "Camera 1" or user-defined "Stage Left"
  connected: boolean;
}

const cameraRegistry = new Map<string, CameraInfo>();
```

**Action Settings:**
```typescript
interface ActionSettings {
  cameraId: string;  // Which camera this button controls
  // ... other settings (preset, increment, etc.)
}
```

### Important Implementation Notes

1. **Do NOT detach kernel driver** - **CRITICAL** for OBS/vMix compatibility
   - Do NOT call `interface.detachKernelDriver()`
   - Do NOT call `interface.claimInterface()`
   - Control transfers work without claiming the interface
2. **Per-camera device handles** - Each camera gets its own USB device handle
3. **Camera registry** - Maintain map of all connected cameras, update on hot-plug
4. **Command routing** - Actions lookup their target camera in registry before sending commands
5. **Command queuing** - Serialize USB control transfers per camera to avoid conflicts
6. **Error handling** - Handle device disconnection, timeouts, permission errors per camera
7. **Rate limiting** - Limit continuous movement updates to ~10 commands/second per camera
8. **Preset storage** - UVC86 has no built-in preset memory; store positions in Stream Deck action settings
9. **Global camera names** - Store user-defined camera names in global plugin settings
