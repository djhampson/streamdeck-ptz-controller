# Technical Reference - Yealink UVC86 USB Control

This document provides detailed technical information for implementing USB control of the Yealink UVC86 camera with **multi-camera support**, based on the [yealink-ptz-cli-macos](https://github.com/djhampson/yealink-ptz-cli-macos) reference implementation.

## Key Features

- **Multi-Camera Support**: Control multiple cameras simultaneously
- **OBS/vMix Compatible**: Camera control works without disrupting video streaming
- **Hot-Plug Detection**: Automatically detects cameras being connected/disconnected
- **Per-Camera State**: Independent control and position tracking for each camera

## USB Device Information

```
Vendor ID:  0x6993 (Yealink)
Product ID: 0xB050 (UVC86 Camera)
Interface:  1 (UVC Control Interface)
```

## UVC Control Transfer Specification

### Request Format

All camera control is performed using USB Control Transfers to the UVC control interface:

| Parameter | Value | Description |
|-----------|-------|-------------|
| Interface | 1 | UVC control interface |
| wIndex | `0x0100` | Interface number shifted left 8 bits |
| Timeout | 10000 ms | 10 second timeout |

### Request Types

**GET_CUR (Read Current Value):**
```
bmRequestType: 0xA1 (Device-to-Host, Class, Interface)
bRequest:      0x81 (GET_CUR)
wValue:        Control Selector (see below)
wIndex:        0x0100 (Interface 1)
wLength:       Data length (8 for pan/tilt, 2 for zoom)
```

**SET_CUR (Write Current Value):**
```
bmRequestType: 0x21 (Host-to-Device, Class, Interface)
bRequest:      0x01 (SET_CUR)
wValue:        Control Selector (see below)
wIndex:        0x0100 (Interface 1)
wLength:       Data length (8 for pan/tilt, 2 for zoom)
```

### Control Selectors (wValue)

| Feature | wValue | Data Size | Description |
|---------|--------|-----------|-------------|
| Pan/Tilt | `0x0D00` | 8 bytes | Absolute pan and tilt position |
| Zoom | `0x0B00` | 2 bytes | Absolute zoom level |

## Data Format Specifications

### Pan/Tilt Control

**Buffer Size:** 8 bytes

**Format:** Two signed 32-bit integers, little-endian

**Structure:**
```
Byte 0-3: Pan position (int32, little-endian, in arc-seconds)
Byte 4-7: Tilt position (int32, little-endian, in arc-seconds)
```

**Coordinate System:**
- Pan: Negative = left, Positive = right, 0 = center
- Tilt: Negative = down, Positive = up, 0 = center

**Unit Conversion:**
```
Arc-seconds = Degrees × 3600
Degrees = Arc-seconds ÷ 3600
```

**Example (TypeScript/JavaScript):**
```typescript
// Encode pan/tilt degrees to UVC buffer
function encodePanTilt(panDegrees: number, tiltDegrees: number): Buffer {
  const buffer = Buffer.alloc(8);
  const panArcSec = Math.round(panDegrees * 3600);
  const tiltArcSec = Math.round(tiltDegrees * 3600);

  buffer.writeInt32LE(panArcSec, 0);
  buffer.writeInt32LE(tiltArcSec, 4);

  return buffer;
}

// Decode UVC buffer to pan/tilt degrees
function decodePanTilt(buffer: Buffer): { pan: number, tilt: number } {
  const panArcSec = buffer.readInt32LE(0);
  const tiltArcSec = buffer.readInt32LE(4);

  return {
    pan: panArcSec / 3600,
    tilt: tiltArcSec / 3600
  };
}
```

**Example Values:**
```
Home position (0°, 0°):
  Buffer: [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]

Pan 45° right, tilt 20° up:
  Pan:  45 × 3600 = 162000 (0x27910) = [0x10, 0x79, 0x02, 0x00]
  Tilt: 20 × 3600 = 72000 (0x11940) = [0x40, 0x19, 0x01, 0x00]
  Buffer: [0x10, 0x79, 0x02, 0x00, 0x40, 0x19, 0x01, 0x00]

Pan 30° left, tilt 15° down:
  Pan:  -30 × 3600 = -108000 (0xFFFE5BC0) = [0xC0, 0x5B, 0xFE, 0xFF]
  Tilt: -15 × 3600 = -54000 (0xFFFF2D30) = [0x30, 0x2D, 0xFF, 0xFF]
  Buffer: [0xC0, 0x5B, 0xFE, 0xFF, 0x30, 0x2D, 0xFF, 0xFF]
```

### Zoom Control

**Buffer Size:** 2 bytes

**Format:** Unsigned 16-bit integer, little-endian

**Range:** 0-100 (percentage)

**Structure:**
```
Byte 0-1: Zoom level (uint16, little-endian, 0-100)
```

**Example (TypeScript/JavaScript):**
```typescript
// Encode zoom percentage to UVC buffer
function encodeZoom(zoomPercent: number): Buffer {
  const buffer = Buffer.alloc(2);
  const clamped = Math.min(100, Math.max(0, Math.round(zoomPercent)));
  buffer.writeUInt16LE(clamped, 0);
  return buffer;
}

// Decode UVC buffer to zoom percentage
function decodeZoom(buffer: Buffer): number {
  return buffer.readUInt16LE(0);
}
```

**Example Values:**
```
Zoom 0% (wide):
  Buffer: [0x00, 0x00]

Zoom 50% (mid):
  Buffer: [0x32, 0x00]

Zoom 100% (telephoto):
  Buffer: [0x64, 0x00]
```

## Node.js USB Implementation

### Device Discovery (Multi-Camera)

```typescript
import usb from 'usb';

const YEALINK_VID = 0x6993;
const UVC86_PID = 0xB050;

interface CameraInfo {
  device: usb.Device;
  cameraId: string;
  friendlyName: string;
  busNumber: number;
  deviceAddress: number;
  connected: boolean;
}

// Find all connected Yealink UVC86 cameras
function findAllCameras(): CameraInfo[] {
  const devices = usb.getDeviceList();
  const cameras: CameraInfo[] = [];

  let cameraIndex = 1;
  for (const device of devices) {
    const desc = device.deviceDescriptor;
    if (desc.idVendor === YEALINK_VID && desc.idProduct === UVC86_PID) {
      const cameraId = `bus-${device.busNumber}-device-${device.deviceAddress}`;
      cameras.push({
        device,
        cameraId,
        friendlyName: `Camera ${cameraIndex}`,  // Default name, can be customized
        busNumber: device.busNumber,
        deviceAddress: device.deviceAddress,
        connected: true
      });
      cameraIndex++;
    }
  }

  return cameras;
}

// Camera Registry Singleton
class CameraRegistry {
  private static instance: CameraRegistry;
  private cameras = new Map<string, CameraInfo>();

  static getInstance(): CameraRegistry {
    if (!CameraRegistry.instance) {
      CameraRegistry.instance = new CameraRegistry();
    }
    return CameraRegistry.instance;
  }

  scan(): void {
    const foundCameras = findAllCameras();

    // Mark all as disconnected first
    for (const camera of this.cameras.values()) {
      camera.connected = false;
    }

    // Update with found cameras
    for (const camera of foundCameras) {
      const existing = this.cameras.get(camera.cameraId);
      if (existing) {
        existing.device = camera.device;
        existing.connected = true;
      } else {
        this.cameras.set(camera.cameraId, camera);
      }
    }
  }

  getCamera(cameraId: string): CameraInfo | undefined {
    return this.cameras.get(cameraId);
  }

  getAllCameras(): CameraInfo[] {
    return Array.from(this.cameras.values());
  }

  getConnectedCameras(): CameraInfo[] {
    return Array.from(this.cameras.values()).filter(c => c.connected);
  }
}
```

### Opening Device

```typescript
function openCamera(device: usb.Device): void {
  device.open();

  // Get interface 1 (UVC control interface) - but don't claim it!
  // const interface1 = device.interface(1);

  // **CRITICAL FOR OBS/vMix COMPATIBILITY:**
  // Do NOT detach kernel driver - preserves video streaming
  // Do NOT claim interface - allows video apps to use camera
  // Control transfers work without claiming the interface

  // Just open the device - control transfers can be sent directly
}
```

### Hot-Plug Detection

```typescript
// Listen for USB device attach/detach events
usb.on('attach', (device: usb.Device) => {
  const desc = device.deviceDescriptor;
  if (desc.idVendor === YEALINK_VID && desc.idProduct === UVC86_PID) {
    console.log('Yealink camera connected');
    CameraRegistry.getInstance().scan();
    // Notify all actions about camera list update
  }
});

usb.on('detach', (device: usb.Device) => {
  const desc = device.deviceDescriptor;
  if (desc.idVendor === YEALINK_VID && desc.idProduct === UVC86_PID) {
    console.log('Yealink camera disconnected');
    CameraRegistry.getInstance().scan();
    // Notify all actions about camera list update
  }
});
```

### Control Transfer Functions

```typescript
const UVC_INTERFACE = 1;
const GET_CUR = 0x81;
const SET_CUR = 0x01;
const CONTROL_PAN_TILT = 0x0D00;
const CONTROL_ZOOM = 0x0B00;
const TIMEOUT = 10000;

// Read pan/tilt
function getPanTilt(device: usb.Device): Promise<{ pan: number, tilt: number }> {
  return new Promise((resolve, reject) => {
    device.controlTransfer(
      0xA1,                    // bmRequestType (Device-to-Host)
      GET_CUR,                 // bRequest
      CONTROL_PAN_TILT,        // wValue
      UVC_INTERFACE << 8,      // wIndex
      8,                       // wLength
      (error, data) => {
        if (error) return reject(error);
        const pan = data.readInt32LE(0) / 3600;
        const tilt = data.readInt32LE(4) / 3600;
        resolve({ pan, tilt });
      }
    );
  });
}

// Write pan/tilt
function setPanTilt(device: usb.Device, pan: number, tilt: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const buffer = Buffer.alloc(8);
    buffer.writeInt32LE(Math.round(pan * 3600), 0);
    buffer.writeInt32LE(Math.round(tilt * 3600), 4);

    device.controlTransfer(
      0x21,                    // bmRequestType (Host-to-Device)
      SET_CUR,                 // bRequest
      CONTROL_PAN_TILT,        // wValue
      UVC_INTERFACE << 8,      // wIndex
      buffer,                  // data
      (error) => {
        if (error) return reject(error);
        resolve();
      }
    );
  });
}

// Read zoom
function getZoom(device: usb.Device): Promise<number> {
  return new Promise((resolve, reject) => {
    device.controlTransfer(
      0xA1,                    // bmRequestType
      GET_CUR,                 // bRequest
      CONTROL_ZOOM,            // wValue
      UVC_INTERFACE << 8,      // wIndex
      2,                       // wLength
      (error, data) => {
        if (error) return reject(error);
        resolve(data.readUInt16LE(0));
      }
    );
  });
}

// Write zoom
function setZoom(device: usb.Device, zoomPercent: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const buffer = Buffer.alloc(2);
    buffer.writeUInt16LE(Math.min(100, Math.max(0, Math.round(zoomPercent))), 0);

    device.controlTransfer(
      0x21,                    // bmRequestType
      SET_CUR,                 // bRequest
      CONTROL_ZOOM,            // wValue
      UVC_INTERFACE << 8,      // wIndex
      buffer,                  // data
      (error) => {
        if (error) return reject(error);
        resolve();
      }
    );
  });
}
```

## Implementation Best Practices

### 1. Singleton Device Connection

Create a single shared USB device handle for all actions:

```typescript
class CameraController {
  private static instance: CameraController;
  private device: usb.Device | null = null;

  static getInstance(): CameraController {
    if (!CameraController.instance) {
      CameraController.instance = new CameraController();
    }
    return CameraController.instance;
  }

  connect(): boolean {
    if (this.device) return true;

    this.device = findCamera();
    if (!this.device) return false;

    this.device.open();
    return true;
  }

  disconnect(): void {
    if (this.device) {
      this.device.close();
      this.device = null;
    }
  }
}
```

### 2. Command Queue

Serialize USB commands to prevent conflicts:

```typescript
class CommandQueue {
  private queue: Array<() => Promise<any>> = [];
  private processing = false;

  async enqueue<T>(command: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      this.queue.push(async () => {
        try {
          const result = await command();
          resolve(result);
        } catch (error) {
          reject(error);
        }
      });
      this.process();
    });
  }

  private async process(): Promise<void> {
    if (this.processing || this.queue.length === 0) return;

    this.processing = true;
    const command = this.queue.shift()!;
    await command();
    this.processing = false;

    this.process(); // Process next
  }
}
```

### 3. Rate Limiting for Continuous Movement

```typescript
class RateLimiter {
  private lastCommandTime = 0;
  private readonly minInterval: number;

  constructor(maxCommandsPerSecond: number) {
    this.minInterval = 1000 / maxCommandsPerSecond;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T | null> {
    const now = Date.now();
    const elapsed = now - this.lastCommandTime;

    if (elapsed < this.minInterval) {
      return null; // Skip this command
    }

    this.lastCommandTime = now;
    return fn();
  }
}

// Usage: limit to 10 commands/second
const rateLimiter = new RateLimiter(10);
```

### 4. Error Handling

```typescript
async function safePanTilt(device: usb.Device, pan: number, tilt: number): Promise<boolean> {
  try {
    await setPanTilt(device, pan, tilt);
    return true;
  } catch (error) {
    if (error.message.includes('LIBUSB_ERROR_NO_DEVICE')) {
      console.error('Camera disconnected');
      // Trigger reconnection logic
    } else if (error.message.includes('LIBUSB_ERROR_TIMEOUT')) {
      console.error('USB command timeout');
    } else {
      console.error('USB error:', error);
    }
    return false;
  }
}
```

### 5. Position Caching

```typescript
class PositionCache {
  private cachedPosition: { pan: number, tilt: number, zoom: number } | null = null;
  private cacheTime = 0;
  private readonly cacheDuration = 500; // ms

  async getPosition(device: usb.Device): Promise<{ pan: number, tilt: number, zoom: number }> {
    const now = Date.now();

    if (this.cachedPosition && (now - this.cacheTime) < this.cacheDuration) {
      return this.cachedPosition;
    }

    const [panTilt, zoom] = await Promise.all([
      getPanTilt(device),
      getZoom(device)
    ]);

    this.cachedPosition = { ...panTilt, zoom };
    this.cacheTime = now;

    return this.cachedPosition;
  }

  invalidate(): void {
    this.cachedPosition = null;
  }
}
```

## Camera Capabilities & Limits

Based on the Yealink UVC86 specifications:

- **Pan Range**: Approximately ±170° (verify with actual device)
- **Tilt Range**: Approximately -30° to +90° (verify with actual device)
- **Zoom Range**: 0-100% (12x optical zoom)
- **Movement Speed**: Controlled by camera firmware, not adjustable via UVC
- **Preset Memory**: None (must be implemented in software)

## Troubleshooting

### Permission Errors (macOS)

If you get "Access denied" errors:
1. Grant terminal/app permission to access USB devices
2. May need to run with sudo on first connection
3. Consider creating proper USB permissions (limited on macOS)

### Device Not Found

1. Check camera is powered on and connected
2. Verify VID/PID with `lsusb` or System Information
3. Check if camera is being used by another application

### Commands Not Working

1. Verify interface 1 is the control interface
2. Check wIndex is correctly set to `0x0100`
3. Ensure you're NOT detaching kernel driver
4. Check buffer endianness (should be little-endian)
5. Verify timeout is sufficient (10 seconds recommended)

### Video Streaming Stops

If video stops working after USB control:
- **Cause**: Kernel driver was detached
- **Solution**: Do NOT call `interface.detachKernelDriver()`
- The UVC control interface can be accessed without detaching drivers

## References

- **C++ Reference Implementation**: https://github.com/djhampson/yealink-ptz-cli-macos
- **UVC Specification**: USB Video Class 1.5 specification
- **Node.js USB Library**: https://github.com/node-usb/node-usb
- **Yealink UVC86 Manual**: https://www.yealink.com/ydoc/uvc86/
