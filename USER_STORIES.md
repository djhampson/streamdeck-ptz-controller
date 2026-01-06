# PTZ Controller Plugin - User Stories

## Project Context
**Primary Use Case**: Live streaming/broadcasting (multi-camera setups)
**Camera Model**: Yealink UVC86 (VID: 0x6993, PID: 0xB050)
**Camera Protocol**: UVC (USB Video Class) control transfers via libusb
**Multi-Camera Support**: YES - control multiple cameras simultaneously
**Target Users**: Live stream operators, church AV teams, broadcasters with multi-camera productions

## Technical Foundation
This plugin will leverage the implementation patterns from [yealink-ptz-cli-macos](https://github.com/djhampson/yealink-ptz-cli-macos), which uses:
- **libusb** for direct USB communication (Node.js bindings: `usb` or `node-libusb`)
- **UVC control transfers** for PTZ commands (doesn't interfere with video streaming)
- **Absolute positioning** (pan/tilt in degrees, zoom as percentage 0-100)
- **Arc-second encoding** for pan/tilt (degrees × 3600)

---

## Epic 1: Camera Connection Management

### US-1.1: Connect to Multiple PTZ Cameras via USB
**As a** live stream operator
**I want to** connect to multiple Yealink UVC86 cameras via USB
**So that** I can control different cameras from my Stream Deck

**Acceptance Criteria:**
- Plugin detects all connected Yealink UVC86 cameras (VID: 0x6993, PID: 0xB050)
- Each camera is uniquely identified (by USB bus/device address or serial number)
- User can select which camera to control in each action's property inspector
- Connection status is displayed on Stream Deck button per camera
- Plugin automatically reconnects if any camera connection is lost
- Error messages show which specific camera failed
- Works without interfering with video streaming on any camera
- Supports controlling different cameras from different buttons simultaneously

**Technical Notes:**
- Use Node.js `usb` package (libusb bindings) for direct USB communication
- Enumerate all devices with VID 0x6993, PID 0xB050 on plugin startup
- Identify cameras by USB location (bus number + device address) or serial number if available
- Maintain separate device handles for each camera in a device registry/map
- Target UVC interface 1 for control transfers
- Use request type 0xA1 (GET_CUR) for reads, 0x21 (SET_CUR) for writes
- Control selectors: Pan/Tilt (0x0D00), Zoom (0x0B00)
- Set wIndex to `UVC_INTERFACE << 8` (interface 1 = 0x0100)
- 10-second timeout for control transfers
- Do NOT detach kernel driver (preserves video streaming)
- Listen for USB attach/detach events to handle hot-plug

---

### US-1.2: Select Camera for Each Action
**As a** live stream operator with multiple cameras
**I want to** select which camera each Stream Deck button controls
**So that** I can organize my controls by camera

**Acceptance Criteria:**
- Property inspector shows dropdown list of all connected cameras
- Cameras are labeled clearly (e.g., "Camera 1 (Bus 1-3)", "Camera 2 (Bus 1-4)")
- If cameras have unique serial numbers, use those in the label
- Dropdown updates when cameras are connected/disconnected
- Selected camera is persisted in action settings
- Button shows camera identifier on the Stream Deck display
- If selected camera is disconnected, button shows error state

**Technical Notes:**
- Store camera identifier in action settings (USB bus/device address or serial number)
- Camera identifier format: `"bus-{busNumber}-device-{deviceAddress}"` or `"serial-{serialNumber}"`
- Use a friendly name generator: "Camera 1", "Camera 2", etc. based on enumeration order
- Allow optional user-defined camera names in global plugin settings
- Property inspector uses `<sdpi-select>` component with dynamic camera list

---

### US-1.3: Display Camera Connection Status
**As a** live stream operator
**I want to** see the camera connection status on my Stream Deck
**So that** I know if the camera is ready to accept commands

**Acceptance Criteria:**
- Button shows green/connected indicator when selected camera is connected
- Button shows red/disconnected indicator when selected camera is not connected
- Connection status updates in real-time
- Visual indicator is clear and easy to understand at a glance
- Button shows camera name/number to identify which camera it controls

---

## Epic 2: Pan and Tilt Control

### US-2.1: Pan Camera Left
**As a** live stream operator
**I want to** pan the camera to the left using a Stream Deck button
**So that** I can adjust the camera view during a broadcast

**Acceptance Criteria:**
- Button sends UVC pan command when pressed (moving left = decreasing degrees)
- Camera movement starts when button is pressed (key down)
- Camera movement stops when button is released (key up) [momentary mode]
- Camera movement starts on press and stops on next press [continuous mode]
- User can configure momentary vs continuous mode in property inspector
- Pan increment is configurable (e.g., 5°, 10°, 15°, custom)
- Button shows movement indicator while camera is panning

**Technical Notes:**
- Use UVC SET_CUR (0x21) with pan/tilt control selector (0x0D00)
- Pan/tilt data: 8 bytes (two int32 values in little-endian)
  - Bytes 0-3: Pan in arc-seconds (degrees × 3600)
  - Bytes 4-7: Tilt in arc-seconds
- Read current position with GET_CUR (0xA1), modify pan value, write back
- For momentary mode: implement continuous adjustment loop while key held
- Movement increment based on user setting (default: 10 degrees)

---

### US-2.2: Pan Camera Right
**As a** live stream operator
**I want to** pan the camera to the right using a Stream Deck button
**So that** I can adjust the camera view during a broadcast

**Acceptance Criteria:**
- (Same as US-2.1 but for right direction)

---

### US-2.3: Tilt Camera Up
**As a** live stream operator
**I want to** tilt the camera upward using a Stream Deck button
**So that** I can adjust the vertical angle during a broadcast

**Acceptance Criteria:**
- Button sends VISCA tilt up command when pressed
- Movement behavior follows configured mode (momentary/continuous)
- Tilt speed is configurable (slow, medium, fast, or custom value)
- Button shows movement indicator while camera is tilting

---

### US-2.4: Tilt Camera Down
**As a** live stream operator
**I want to** tilt the camera downward using a Stream Deck button
**So that** I can adjust the vertical angle during a broadcast

**Acceptance Criteria:**
- (Same as US-2.3 but for down direction)

---

### US-2.5: Diagonal Pan/Tilt Movement
**As a** live stream operator
**I want to** move the camera diagonally (e.g., up-right, down-left)
**So that** I can quickly reposition the camera in one motion

**Acceptance Criteria:**
- Buttons support combined pan/tilt movements (8 directions total)
- Speed is configurable for both pan and tilt components
- Movement behavior follows configured mode (momentary/continuous)

**Technical Notes:**
- VISCA supports simultaneous pan/tilt commands
- May implement as separate action types or combined action with direction selector

---

## Epic 3: Zoom Control

### US-3.1: Zoom In
**As a** live stream operator
**I want to** zoom the camera in using a Stream Deck button
**So that** I can get a closer view of the subject

**Acceptance Criteria:**
- Button sends UVC zoom command when pressed (increasing percentage)
- Zoom movement starts when button is pressed (key down)
- Zoom movement stops when button is released (key up) [momentary mode]
- Zoom movement starts on press and stops on next press [continuous mode]
- User can configure momentary vs continuous mode in property inspector
- Zoom increment is configurable (e.g., 5%, 10%, 20%, custom)
- Button shows movement indicator while camera is zooming
- Zoom is clamped to 0-100% range

**Technical Notes:**
- Use UVC SET_CUR (0x21) with zoom control selector (0x0B00)
- Zoom data: 2 bytes (uint16 in little-endian), representing percentage (0-100)
- Read current zoom with GET_CUR (0xA1), add increment, clamp to 100, write back
- For momentary mode: implement continuous adjustment loop while key held
- Zoom increment based on user setting (default: 10%)

---

### US-3.2: Zoom Out
**As a** live stream operator
**I want to** zoom the camera out using a Stream Deck button
**So that** I can get a wider view of the scene

**Acceptance Criteria:**
- (Same as US-3.1 but for zoom out direction)

---

## Epic 4: Preset Position Management

### US-4.1: Recall Preset Position
**As a** live stream operator
**I want to** recall a saved preset position
**So that** I can quickly switch between pre-configured camera angles

**Acceptance Criteria:**
- Button recalls a saved pan/tilt/zoom position stored in plugin settings
- Preset can be named in property inspector (e.g., "Wide Shot", "Speaker", "Choir")
- Button displays the preset name on the Stream Deck key
- Camera smoothly moves to the preset position when button is pressed
- Visual feedback shows preset is being recalled (movement indicator)
- Button shows active state if current camera position matches this preset (within tolerance)

**Technical Notes:**
- Store preset as JSON: `{ name: "Wide", pan: 0, tilt: 0, zoom: 50 }`
- Recall by sending SET_CUR commands for pan/tilt and zoom to saved values
- May need small delay between pan/tilt and zoom commands
- Compare current position to preset (tolerance: ±1° for pan/tilt, ±2% for zoom)
- Note: UVC86 doesn't have built-in preset memory, so store in plugin settings

---

### US-4.2: Save Current Position as Preset
**As a** live stream operator
**I want to** save the current camera position to a preset button
**So that** I can recall it later during broadcasts

**Acceptance Criteria:**
- Button reads current camera position and saves to its settings
- Preset can be named in property inspector (or use default like "Preset 1")
- Button displays the preset name on the Stream Deck key
- Visual confirmation is shown when preset is successfully saved (flash green, etc.)
- User receives error if save operation fails (can't read position)

**Technical Notes:**
- Use GET_CUR (0xA1) to read current pan/tilt (8 bytes) and zoom (2 bytes)
- Parse int32 pan/tilt values and convert from arc-seconds to degrees
- Parse uint16 zoom percentage
- Store in action settings: `{ name: "Preset Name", pan: X, tilt: Y, zoom: Z }`
- Update button title to show preset name after save

---

### US-4.3: Clear/Delete Preset
**As a** live stream operator
**I want to** delete a saved preset position
**So that** I can clean up unused presets

**Acceptance Criteria:**
- Button clears a specific preset number
- Preset number is configurable in property inspector
- Visual confirmation is shown when preset is deleted
- Prevent accidental deletion (e.g., long press or double press)

---

## Epic 5: Property Inspector Configuration

### US-5.1: Select Camera in Property Inspector
**As a** live stream operator
**I want to** select which camera an action controls in the property inspector
**So that** I can assign different buttons to different cameras

**Acceptance Criteria:**
- Dropdown shows all detected Yealink UVC86 cameras
- Each camera shows a friendly name (e.g., "Camera 1", "Camera 2") and technical identifier
- "Refresh" button to re-scan for cameras
- Shows camera connection status (connected/disconnected)
- If no cameras detected, shows helpful message
- Selection is saved and persists across Stream Deck restarts

**Technical Notes:**
- Use `<sdpi-select>` component with dynamic options
- Options populated via JavaScript from plugin's camera list
- Plugin sends camera list updates via `sendToPropertyInspector`
- Store selected camera ID in action settings

---

### US-5.2: Configure Movement Increment Settings
**As a** live stream operator
**I want to** configure how much the camera moves per button press
**So that** I can customize movement behavior for my workflow

**Acceptance Criteria:**
- Increment selector for pan movements (slider: 1° to 45°, default 10°)
- Increment selector for tilt movements (slider: 1° to 45°, default 10°)
- Increment selector for zoom (slider: 1% to 50%, default 10%)
- Preview or description of what each increment means
- Settings apply per action (different buttons can have different increments)

---

### US-5.3: Configure Movement Mode
**As a** live stream operator
**I want to** configure whether movements are momentary or continuous
**So that** I can choose the control style that works best for me

**Acceptance Criteria:**
- Radio button or toggle: "Momentary" vs "Continuous"
- Clear explanation of each mode
- Setting applies per button/action instance

---

### US-5.4: Name Cameras Globally
**As a** live stream operator with multiple cameras
**I want to** assign friendly names to my cameras
**So that** I can easily identify them (e.g., "Stage Left", "Pulpit", "Choir")

**Acceptance Criteria:**
- Global plugin settings page accessible from any property inspector
- Shows list of all detected cameras with current names
- Each camera has text field to edit its name
- Names are persisted globally (apply to all actions)
- Names appear in camera selection dropdowns
- If camera is disconnected and reconnected, name is preserved (by USB location or serial)

**Technical Notes:**
- Store camera names in global plugin settings (not per-action)
- Camera names stored in JSON map: `{ "bus-1-device-3": "Stage Left", ... }`
- Use Stream Deck's global settings API
- Property inspector includes link/button to open global settings

---

## Epic 6: Visual Feedback & UI

### US-6.1: Display Movement Indicators
**As a** live stream operator
**I want to** see visual indicators when the camera is moving
**So that** I know my commands are being executed

**Acceptance Criteria:**
- Button shows animated or highlighted state during movement
- Different indicators for pan, tilt, and zoom (if distinguishable)
- Indicator clears when movement stops

---

### US-6.2: Customize Button Icons
**As a** live stream operator
**I want to** use intuitive icons for each camera control
**So that** I can quickly identify controls on my Stream Deck

**Acceptance Criteria:**
- Default icons for pan (←, →, ↑, ↓, ↗, ↖, ↙, ↘)
- Default icons for zoom (Z+, Z-, or + -)
- Default icons for presets (numbers 1-99)
- Icons are clear and readable on Stream Deck display
- Option to customize icons via property inspector (future enhancement)

---

## Epic 7: Error Handling & Reliability

### US-7.1: Handle Connection Loss Gracefully
**As a** live stream operator
**I want to** be notified if camera connection is lost
**So that** I can troubleshoot and reconnect quickly

**Acceptance Criteria:**
- All buttons show disconnected status if connection is lost
- Plugin attempts automatic reconnection
- User can manually trigger reconnection attempt
- Clear error messages indicate connection issues

---

### US-7.2: Handle UVC Command Errors
**As a** live stream operator
**I want to** be notified if a camera command fails
**So that** I can understand and resolve issues

**Acceptance Criteria:**
- Failed commands are logged to Stream Deck logs
- Visual feedback on button if command fails (flash red, etc.)
- Error doesn't crash the plugin
- Clear error messages for common issues (USB timeout, device disconnected, invalid values, etc.)

---

### US-7.3: Preserve Video Streaming Compatibility
**As a** live stream operator
**I want to** control the camera without disrupting OBS or other streaming software
**So that** I can adjust camera positions during active streams

**Acceptance Criteria:**
- Camera control works while OBS/vMix/other software is using camera video
- Video feed remains stable during pan/tilt/zoom commands
- No video interruptions or reconnections when plugin connects/disconnects
- Multiple applications can access camera simultaneously (plugin for control, OBS for video)
- Works on both macOS and Windows

**Technical Notes:**
- **CRITICAL**: Do NOT call `interface.detachKernelDriver()` or `interface.claimInterface()`
- UVC control transfers work without claiming the interface
- Video streaming and PTZ control use different USB endpoints/interfaces
- This is already implemented correctly in yealink-ptz-cli-macos reference
- Test thoroughly with OBS Studio, vMix, and native camera apps
- Document this compatibility as a key feature

---

## Future Enhancements (Out of Scope for MVP)

### US-F.1: Camera Settings Control
**As a** live stream operator
**I want to** adjust camera settings (exposure, white balance, etc.) from Stream Deck
**So that** I can fine-tune image quality during broadcasts

---

### US-F.2: Preset Sequences/Macros
**As a** live stream operator
**I want to** create preset sequences that move through multiple positions
**So that** I can automate complex camera movements

---

### US-F.3: Focus Control
**As a** live stream operator
**I want to** control camera focus manually
**So that** I can ensure subjects are in focus

---

## Development Priorities

**Phase 1 - MVP (Minimum Viable Product):**
- US-1.1, US-1.2, US-1.3 (Multi-camera connection management)
- US-2.1, US-2.2, US-2.3, US-2.4 (Basic pan/tilt)
- US-3.1, US-3.2 (Zoom)
- US-4.1 (Recall presets)
- US-5.1, US-5.2, US-5.3 (Camera selection and configuration)
- US-7.1, US-7.2, US-7.3 (Error handling and OBS compatibility)

**Phase 2 - Enhanced Control:**
- US-2.5 (Diagonal movement)
- US-4.2, US-4.3 (Preset save/delete)
- US-5.4 (Global camera naming)
- US-6.1, US-6.2 (Enhanced visual feedback)

**Phase 3 - Advanced Features:**
- Future enhancements as needed

---

## Technical Architecture Notes

### UVC Protocol Implementation (Based on yealink-ptz-cli-macos)
- **USB Library**: Use Node.js `usb` package (Node bindings for libusb)
- **Device Detection**: Enumerate ALL devices with VID 0x6993, PID 0xB050 (Yealink UVC86)
- **Device Identification**:
  - Primary: USB bus number + device address (e.g., "bus-1-device-3")
  - Fallback: Serial number if available via device descriptor
  - Generate friendly names: "Camera 1", "Camera 2" based on enumeration order
- **Multi-Camera Management**:
  - Maintain device registry: Map of camera ID → USB device handle
  - Each action stores its target camera ID in settings
  - Support hot-plug: listen for USB attach/detach events, update registry
- **Control Transfers**: Use `controlTransfer()` method on USB device
  - GET_CUR: requestType=0xA1, request=0x81, value=selector, index=0x0100
  - SET_CUR: requestType=0x21, request=0x01, value=selector, index=0x0100
  - Selectors: Pan/Tilt=0x0D00, Zoom=0x0B00
  - Timeout: 10000ms (10 seconds)

### Data Encoding/Decoding
- **Pan/Tilt**: 8-byte buffer, two int32 (little-endian), values in arc-seconds
  ```javascript
  // Encode degrees to arc-seconds
  const panArcSec = Math.round(panDegrees * 3600);
  buffer.writeInt32LE(panArcSec, 0);
  buffer.writeInt32LE(tiltArcSec, 4);

  // Decode arc-seconds to degrees
  const panDegrees = buffer.readInt32LE(0) / 3600;
  const tiltDegrees = buffer.readInt32LE(4) / 3600;
  ```
- **Zoom**: 2-byte buffer, uint16 (little-endian), percentage 0-100
  ```javascript
  buffer.writeUInt16LE(Math.min(100, Math.max(0, zoomPercent)), 0);
  ```

### State Management
- **Connection State**: Track multiple USB device handles in device registry
- **Device Registry**: Map structure `{ cameraId: { device, handle, name, connected } }`
- **Movement State**: Track per-action for visual feedback
- **Preset Storage**: Store in Stream Deck action settings (not camera memory)
- **Position Caching**: Cache last-known position per camera to reduce GET_CUR calls
- **Global Settings**: Store camera names globally, accessible across all actions

### USB Device Management (Multi-Camera)
- **Device Access**: Plugin requires USB permissions (may need sudo on first run or proper udev rules)
- **Device Registry Pattern**:
  ```javascript
  const cameraRegistry = new Map();
  // Key: "bus-1-device-3" or "serial-ABC123"
  // Value: { device, name: "Stage Left", connected: true }
  ```
- **Hot-plug Detection**: Listen for USB device attach/detach events, update all actions
- **Per-Camera Handles**: Each camera gets its own device handle (not shared)
- **Cleanup**: Properly release all device handles on plugin shutdown
- **Kernel Driver**: **CRITICAL** - Do NOT detach kernel driver (preserves video streaming for OBS/vMix)
- **Command Routing**: Actions lookup their camera in registry before sending commands

### Error Handling
- Handle USB transfer errors (device disconnected, timeout, etc.)
- Handle invalid position values (clamp to camera limits)
- Log errors to Stream Deck logs directory
- Show connection errors on button displays

### Performance Considerations
- Debounce rapid button presses to avoid USB command flooding
- Rate-limit continuous movement updates (e.g., max 10 commands/sec)
- Implement command queue to serialize USB transfers
- Cache camera position to minimize GET_CUR reads
