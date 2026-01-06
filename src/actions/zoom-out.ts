import { action, KeyDownEvent, KeyUpEvent, SingletonAction, WillAppearEvent, SendToPluginEvent } from "@elgato/streamdeck";
import streamDeck from "@elgato/streamdeck";
import type { JsonValue } from "@elgato/utils";
import { CameraRegistry } from "../camera-registry";

/**
 * Settings for the zoom-out action
 */
type ZoomOutSettings = {
	cameraId?: string;
	increment?: number; // percentage per press (default: 10)
	mode?: "momentary" | "continuous"; // default: momentary
};

/**
 * An action that zooms the camera out
 */
@action({ UUID: "com.djhampson.ptz-controller.zoom-out" })
export class ZoomOut extends SingletonAction<ZoomOutSettings> {
	private movementInterval?: NodeJS.Timeout;

	/**
	 * When the action appears, show the current state
	 */
	override async onWillAppear(ev: WillAppearEvent<ZoomOutSettings>): Promise<void> {
		await this.updateDisplay(ev);
	}

	/**
	 * Handle messages from the property inspector
	 */
	override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, ZoomOutSettings>): Promise<void> {
		const payload = ev.payload as { event?: string };

		if (payload.event === 'getCameraList') {
			const registry = CameraRegistry.getInstance();
			const cameras = registry.getAllCameras().map(camera => ({
				cameraId: camera.cameraId,
				friendlyName: camera.friendlyName,
				connected: camera.connected
			}));

			await streamDeck.ui.sendToPropertyInspector({
				event: 'cameraList',
				cameras
			});
		}
	}

	/**
	 * When the button is pressed, start zooming out
	 */
	override async onKeyDown(ev: KeyDownEvent<ZoomOutSettings>): Promise<void> {
		const { cameraId, increment = 10, mode = "momentary" } = ev.payload.settings;

		if (!cameraId) {
			streamDeck.logger.warn("Zoom out: No camera selected");
			await ev.action.setTitle("No Camera\nSelected");
			return;
		}

		const registry = CameraRegistry.getInstance();
		const camera = registry.getCamera(cameraId);

		if (!camera || !camera.connected) {
			streamDeck.logger.warn(`Zoom out: Camera ${cameraId} not connected`);
			await ev.action.setTitle("Camera\nOffline");
			return;
		}

		// Open camera if not already open
		if (!registry.openCamera(cameraId)) {
			streamDeck.logger.error(`Zoom out: Failed to open camera ${cameraId}`);
			await ev.action.setTitle("Camera\nError");
			return;
		}

		if (mode === "continuous") {
			// Toggle mode: press once to start, press again to stop
			if (this.movementInterval) {
				this.stopMovement();
				await ev.action.setTitle(`${camera.friendlyName}\nZoom Out`);
			} else {
				this.startContinuousMovement(cameraId, increment);
				await ev.action.setTitle(`${camera.friendlyName}\n- Zooming`);
			}
		} else {
			// Momentary mode: zoom while key is held
			this.startContinuousMovement(cameraId, increment);
			await ev.action.setTitle(`${camera.friendlyName}\n- Zooming`);
		}
	}

	/**
	 * When the button is released, stop zooming (momentary mode only)
	 */
	override async onKeyUp(ev: KeyUpEvent<ZoomOutSettings>): Promise<void> {
		const { cameraId, mode = "momentary" } = ev.payload.settings;

		// Only stop on key up in momentary mode
		if (mode === "momentary") {
			this.stopMovement();

			if (cameraId) {
				const registry = CameraRegistry.getInstance();
				const camera = registry.getCamera(cameraId);
				if (camera) {
					await ev.action.setTitle(`${camera.friendlyName}\nZoom Out`);
				}
			}
		}
	}

	/**
	 * Start continuous zoom movement
	 */
	private startContinuousMovement(cameraId: string, increment: number): void {
		// Clear any existing interval
		this.stopMovement();

		const registry = CameraRegistry.getInstance();

		// Execute first zoom immediately
		this.zoomOut(cameraId, increment);

		// Then continue zooming at regular intervals (10 times per second)
		this.movementInterval = setInterval(() => {
			this.zoomOut(cameraId, increment);
		}, 100);
	}

	/**
	 * Stop continuous zoom movement
	 */
	private stopMovement(): void {
		if (this.movementInterval) {
			clearInterval(this.movementInterval);
			this.movementInterval = undefined;
		}
	}

	/**
	 * Execute a single zoom-out command
	 */
	private async zoomOut(cameraId: string, increment: number): Promise<void> {
		const registry = CameraRegistry.getInstance();
		const camera = registry.getCamera(cameraId);

		if (!camera || !camera.connected) {
			this.stopMovement();
			return;
		}

		try {
			// Read current zoom position using callback-based API
			camera.device.controlTransfer(
				0xA1, // GET_CUR
				0x81, // request
				0x0B00, // Zoom selector
				0x0100, // interface 1
				2, // length (uint16)
				(error, data) => {
					if (error) {
						streamDeck.logger.error(`Zoom out: Failed to read zoom for camera ${cameraId}:`, error);
						this.stopMovement();
						return;
					}

					if (!data || typeof data === 'number' || !Buffer.isBuffer(data) || data.length !== 2) {
						streamDeck.logger.error(`Zoom out: Expected 2 bytes buffer, got ${Buffer.isBuffer(data) ? data.length : typeof data}`);
						return;
					}

					// Decode current zoom (percentage 0-100)
					const currentZoom = data.readUInt16LE(0);

					// Calculate new zoom (out = decrease, clamped to 0)
					const newZoom = Math.max(0, currentZoom - increment);

					// Don't write if already at min
					if (currentZoom <= 0) {
						streamDeck.logger.debug(`Zoom out: Already at minimum zoom (0%)`);
						return;
					}

					// Encode new zoom
					const writeBuffer = Buffer.alloc(2);
					writeBuffer.writeUInt16LE(newZoom, 0);

					// Send SET_CUR command
					camera.device.controlTransfer(
						0x21, // SET_CUR
						0x01, // request
						0x0B00, // Zoom selector
						0x0100, // interface 1
						writeBuffer,
						(writeError) => {
							if (writeError) {
								streamDeck.logger.error(`Zoom out: Failed to write zoom for camera ${cameraId}:`, writeError);
								this.stopMovement();
								return;
							}

							streamDeck.logger.debug(`Zoom out: ${currentZoom}% → ${newZoom}%`);
						}
					);
				}
			);
		} catch (error) {
			streamDeck.logger.error(`Zoom out failed for camera ${cameraId}:`, error);
			this.stopMovement();
		}
	}

	/**
	 * Update the button display with camera info
	 */
	private async updateDisplay(ev: WillAppearEvent<ZoomOutSettings>): Promise<void> {
		const { cameraId } = ev.payload.settings;

		if (!cameraId) {
			await ev.action.setTitle("No Camera\nSelected");
			return;
		}

		const registry = CameraRegistry.getInstance();
		const camera = registry.getCamera(cameraId);

		if (!camera) {
			await ev.action.setTitle("Camera\nNot Found");
			return;
		}

		await ev.action.setTitle(`${camera.friendlyName}\nZoom Out`);
	}
}
