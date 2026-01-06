# PTZ Controller Plugin - Requirements Summary

## Core Requirements

### 1. Multi-Camera Support ✅
**Requirement**: Support controlling multiple Yealink UVC86 cameras simultaneously from a single Stream Deck.

**Implementation**:
- Detect all connected Yealink UVC86 cameras (VID: 0x6993, PID: 0xB050)
- Assign unique identifiers to each camera (USB bus/device address)
- Allow users to select which camera each button controls
- Maintain separate device handles and state for each camera
- Support hot-plug (cameras can be connected/disconnected during operation)

**User Experience**:
- Each action has a camera selector dropdown in property inspector
- Cameras show as "Camera 1", "Camera 2", etc. by default
- Users can assign custom names like "Stage Left", "Pulpit", "Choir"
- Camera names are stored globally and persist across restarts
- Buttons show which camera they control on the display

---

### 2. OBS/vMix Compatibility ✅
**Requirement**: Camera control must work without interrupting video streaming to OBS, vMix, or other broadcasting software.

**Critical Implementation Details**:
```typescript
// ❌ DO NOT DO THIS:
interface.detachKernelDriver();  // Breaks video streaming!
interface.claimInterface();      // Prevents other apps from using camera!

// ✅ DO THIS INSTEAD:
device.open();  // Just open the device
// Send control transfers directly without claiming interface
device.controlTransfer(...);  // Works without claiming!
```

**Why This Works**:
- UVC cameras have separate endpoints for video streaming and control
- Video streaming uses isochronous endpoints (endpoint 1, etc.)
- PTZ control uses control endpoint (endpoint 0)
- Control transfers can be sent without claiming the interface
- The kernel driver handles video streaming
- Our plugin sends control commands through the control endpoint
- Both can coexist without conflict

**Testing**:
- Start OBS and connect to camera
- Verify video is streaming in OBS
- Launch Stream Deck plugin and connect to same camera
- Send pan/tilt/zoom commands
- Verify OBS video continues uninterrupted
- No reconnections, no black frames, no stuttering

---

## Technical Architecture

### Camera Identification

**Primary Method**: USB Bus + Device Address
```typescript
const cameraId = `bus-${device.busNumber}-device-${device.deviceAddress}`;
// Example: "bus-1-device-3"
```

**Why**:
- Reliable and unique while camera is connected
- Doesn't require reading device descriptors
- Fast enumeration
- Works even if cameras don't have serial numbers

**Limitation**:
- Changes if camera is plugged into different USB port
- User may need to reconfigure actions if USB ports change

**Future Enhancement**: Use serial number if available
```typescript
if (device.deviceDescriptor.iSerialNumber) {
  const cameraId = `serial-${device.deviceDescriptor.iSerialNumber}`;
}
```

### Device Registry Pattern

```typescript
interface CameraInfo {
  device: usb.Device;        // USB device handle
  cameraId: string;          // Unique identifier
  friendlyName: string;      // User-defined or "Camera 1"
  busNumber: number;         // USB bus
  deviceAddress: number;     // USB device address
  connected: boolean;        // Connection status
}

// Singleton registry
const cameraRegistry = new Map<string, CameraInfo>();
```

### Per-Camera State

Each camera maintains independent state:
- **Connection status**: Connected/disconnected
- **Position cache**: Last known pan/tilt/zoom
- **Command queue**: Serialize commands per camera
- **Rate limiter**: 10 commands/second max per camera

### Action Settings

Each Stream Deck action stores:
```typescript
interface ActionSettings {
  // Camera selection
  cameraId: string;           // Which camera this button controls

  // Movement settings (for pan/tilt/zoom actions)
  increment?: number;         // Degrees or percentage
  mode?: 'momentary' | 'continuous';

  // Preset settings (for preset actions)
  preset?: {
    name: string;             // "Wide Shot"
    pan: number;              // Degrees
    tilt: number;             // Degrees
    zoom: number;             // Percentage 0-100
  };
}
```

### Global Settings

Stored once for entire plugin:
```typescript
interface GlobalSettings {
  cameraNames: Record<string, string>;  // Map camera ID to custom name
  // Example: { "bus-1-device-3": "Stage Left", "bus-1-device-4": "Pulpit" }
}
```

---

## Camera Control Protocol

### UVC Control Transfer Specification

**Read Camera State (GET_CUR)**:
```typescript
device.controlTransfer(
  0xA1,              // bmRequestType: Device-to-Host, Class, Interface
  0x81,              // bRequest: GET_CUR
  0x0D00,            // wValue: Pan/Tilt selector (or 0x0B00 for Zoom)
  0x0100,            // wIndex: Interface 1
  8,                 // wLength: 8 bytes for pan/tilt, 2 for zoom
  callback
);
```

**Write Camera Position (SET_CUR)**:
```typescript
device.controlTransfer(
  0x21,              // bmRequestType: Host-to-Device, Class, Interface
  0x01,              // bRequest: SET_CUR
  0x0D00,            // wValue: Pan/Tilt selector (or 0x0B00 for Zoom)
  0x0100,            // wIndex: Interface 1
  buffer,            // Data: 8 bytes for pan/tilt, 2 for zoom
  callback
);
```

### Data Encoding

**Pan/Tilt** (8 bytes):
```typescript
// Encode
const buffer = Buffer.alloc(8);
buffer.writeInt32LE(Math.round(panDegrees * 3600), 0);   // Arc-seconds
buffer.writeInt32LE(Math.round(tiltDegrees * 3600), 4);  // Arc-seconds

// Decode
const panDegrees = buffer.readInt32LE(0) / 3600;
const tiltDegrees = buffer.readInt32LE(4) / 3600;
```

**Zoom** (2 bytes):
```typescript
// Encode
const buffer = Buffer.alloc(2);
buffer.writeUInt16LE(Math.min(100, Math.max(0, zoomPercent)), 0);

// Decode
const zoomPercent = buffer.readUInt16LE(0);
```

---

## User Workflows

### Setup Workflow (First Time)

1. User installs plugin from Stream Deck store
2. User connects Yealink UVC86 camera(s) via USB
3. User drags PTZ control action to Stream Deck
4. Property inspector opens, showing camera dropdown
5. User selects camera from list (e.g., "Camera 1")
6. User configures action (increment, mode, etc.)
7. User repeats for other cameras/buttons

### Multi-Camera Workflow

1. User has 3 cameras: Stage Left, Center, Stage Right
2. User configures custom names in global settings:
   - Camera 1 → "Stage Left"
   - Camera 2 → "Center"
   - Camera 3 → "Stage Right"
3. User sets up Stream Deck layout:
   ```
   [⬅ Stage Left] [➡ Stage Left] [Z+ Stage Left]
   [⬅ Center]     [➡ Center]     [Z+ Center]
   [⬅ Stage Right][➡ Stage Right][Z+ Stage Right]
   ```
4. Each button controls its assigned camera independently

### Live Production Workflow

1. User starts OBS and adds all 3 cameras as video sources
2. Video is streaming from all cameras to OBS
3. User switches Stream Deck page to camera controls
4. During live stream:
   - Presses "Z+ Center" to zoom in on speaker
   - Presses "⬅ Stage Left" to pan left camera
   - Recalls preset "Wide Shot" on any camera
5. **All camera movements happen without interrupting OBS video**
6. No reconnections, no dropped frames

---

## Platform Requirements

### Dependencies

**Node.js**: Version 20 (specified in manifest)

**npm packages**:
```json
{
  "dependencies": {
    "@elgato/streamdeck": "^2.0.0",
    "usb": "^2.x.x"
  }
}
```

### System Requirements

**macOS**:
- macOS 12 or later
- USB permissions (may require user approval on first run)
- No additional drivers needed (UVC is native)

**Windows**:
- Windows 10 or later
- libusb driver (automatically installed with `usb` package)
- May require Zadig to install WinUSB driver for UVC control interface

### USB Permissions

**macOS**: User may see permission dialog on first USB access

**Windows**: May need administrator rights for first run to install USB driver

---

## Camera Specifications

### Yealink UVC86

**USB Identifiers**:
- Vendor ID: `0x6993`
- Product ID: `0xB050`

**Pan/Tilt Ranges** (approximate, verify with actual device):
- Pan: -170° to +170°
- Tilt: -30° to +90°

**Zoom Range**:
- 0% (wide) to 100% (telephoto)
- 12x optical zoom

**Movement Speed**:
- Controlled by camera firmware
- Not adjustable via UVC (fixed speed for absolute positioning)

**Preset Memory**:
- No built-in preset storage in camera
- Plugin must store presets in Stream Deck action settings

---

## Performance Considerations

### Rate Limiting

**Per-Camera**: Maximum 10 commands/second
- Prevents USB bus saturation
- Avoids overwhelming camera firmware

**Implementation**:
```typescript
class RateLimiter {
  private lastCommandTime = 0;
  private readonly minInterval = 100;  // 100ms = 10 commands/sec

  canExecute(): boolean {
    const now = Date.now();
    if (now - this.lastCommandTime >= this.minInterval) {
      this.lastCommandTime = now;
      return true;
    }
    return false;
  }
}
```

### Command Queuing

**Per-Camera**: Serialize control transfers
- Only one command in-flight per camera at a time
- Queue subsequent commands until previous completes
- Prevents USB transfer conflicts

**Implementation**: Simple FIFO queue with Promise-based execution

### Position Caching

**Per-Camera**: Cache last-known position
- Avoid GET_CUR reads when not needed
- Cache TTL: 500ms (configurable)
- Invalidate on successful SET_CUR

**Benefits**:
- Reduces USB traffic
- Faster relative movements (don't need to read current position)

---

## Error Handling

### USB Errors

**Device Disconnected**:
- Mark camera as disconnected in registry
- Update all action button displays to show error
- Attempt reconnection on next USB scan

**Timeout**:
- Log error with camera ID
- Show temporary error indicator on button
- Retry command once, then give up

**Permission Denied**:
- Show clear error message to user
- Provide instructions for granting USB permissions

### Invalid Values

**Position Out of Range**:
- Clamp to camera limits
- Log warning
- Proceed with clamped value

**Camera Not Selected**:
- Show "No Camera" on button
- Prompt user to select camera in property inspector

---

## Testing Requirements

### Multi-Camera Testing

1. Connect 2-3 cameras simultaneously
2. Verify each camera is detected and identified uniquely
3. Control each camera independently from different buttons
4. Verify hot-plug: disconnect/reconnect cameras
5. Verify camera names persist across plugin restart

### OBS Compatibility Testing

**Test Matrix**:
- [ ] OBS Studio (macOS)
- [ ] OBS Studio (Windows)
- [ ] vMix (Windows)
- [ ] Native camera app (macOS)
- [ ] Native camera app (Windows)

**Test Procedure**:
1. Open streaming software and connect to camera
2. Verify video is displaying
3. Connect Stream Deck plugin to same camera
4. Send multiple pan/tilt/zoom commands
5. **Verify video never stops or reconnects**
6. Monitor for dropped frames, black screens, or stuttering

### Stress Testing

**Command Flood**:
- Rapidly press pan/tilt buttons
- Verify rate limiting works
- Verify commands are queued and executed in order
- Verify no USB errors or crashes

**Multi-Camera Stress**:
- Simultaneously send commands to all cameras
- Verify each camera responds correctly
- Verify no cross-talk between cameras

---

## Success Criteria

✅ **Multi-Camera Support**:
- [ ] Detect and enumerate all connected cameras
- [ ] Each button can control a different camera
- [ ] Camera names are customizable and persistent
- [ ] Hot-plug detection works correctly

✅ **OBS Compatibility**:
- [ ] Video streaming continues uninterrupted during PTZ control
- [ ] No reconnections when plugin connects/disconnects
- [ ] Tested with OBS, vMix, and native camera apps

✅ **Reliability**:
- [ ] No crashes or USB errors during normal operation
- [ ] Graceful handling of camera disconnection
- [ ] Commands are rate-limited and queued properly

✅ **User Experience**:
- [ ] Camera selection is intuitive
- [ ] Button displays show camera name and status
- [ ] Property inspector is clear and easy to use
- [ ] Error messages are helpful and actionable
