import { action, KeyDownEvent, KeyUpEvent, SingletonAction, WillAppearEvent, SendToPluginEvent } from "@elgato/streamdeck";
import streamDeck from "@elgato/streamdeck";
import type { JsonValue } from "@elgato/utils";
import { CameraRegistry } from "../camera-registry";

/**
 * Settings for the tilt-down action
 */
type TiltDownSettings = {
	cameraId?: string;
	increment?: number; // degrees per press (default: 10)
	mode?: "momentary" | "continuous"; // default: momentary
};

/**
 * An action that tilts the camera down
 */
@action({ UUID: "com.djhampson.ptz-controller.tilt-down" })
export class TiltDown extends SingletonAction<TiltDownSettings> {
	private movementInterval?: NodeJS.Timeout;

	/**
	 * When the action appears, show the current state
	 */
	override async onWillAppear(ev: WillAppearEvent<TiltDownSettings>): Promise<void> {
		await this.updateDisplay(ev);
	}

	/**
	 * Handle messages from the property inspector
	 */
	override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, TiltDownSettings>): Promise<void> {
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
	 * When the button is pressed, start tilting down
	 */
	override async onKeyDown(ev: KeyDownEvent<TiltDownSettings>): Promise<void> {
		const { cameraId, increment = 10, mode = "momentary" } = ev.payload.settings;

		if (!cameraId) {
			streamDeck.logger.warn("Tilt down: No camera selected");
			await ev.action.setTitle("No Camera\nSelected");
			return;
		}

		const registry = CameraRegistry.getInstance();
		const camera = registry.getCamera(cameraId);

		if (!camera || !camera.connected) {
			streamDeck.logger.warn(`Tilt down: Camera ${cameraId} not connected`);
			await ev.action.setTitle("Camera\nOffline");
			return;
		}

		// Open camera if not already open
		if (!registry.openCamera(cameraId)) {
			streamDeck.logger.error(`Tilt down: Failed to open camera ${cameraId}`);
			await ev.action.setTitle("Camera\nError");
			return;
		}

		if (mode === "continuous") {
			// Toggle mode: press once to start, press again to stop
			if (this.movementInterval) {
				this.stopMovement();
				await ev.action.setTitle(`${camera.friendlyName}\nTilt Down`);
			} else {
				this.startContinuousMovement(cameraId, increment);
				await ev.action.setTitle(`${camera.friendlyName}\n▼ Tilting`);
			}
		} else {
			// Momentary mode: tilt while key is held
			this.startContinuousMovement(cameraId, increment);
			await ev.action.setTitle(`${camera.friendlyName}\n▼ Tilting`);
		}
	}

	/**
	 * When the button is released, stop tilting (momentary mode only)
	 */
	override async onKeyUp(ev: KeyUpEvent<TiltDownSettings>): Promise<void> {
		const { cameraId, mode = "momentary" } = ev.payload.settings;

		// Only stop on key up in momentary mode
		if (mode === "momentary") {
			this.stopMovement();

			if (cameraId) {
				const registry = CameraRegistry.getInstance();
				const camera = registry.getCamera(cameraId);
				if (camera) {
					await ev.action.setTitle(`${camera.friendlyName}\nTilt Down`);
				}
			}
		}
	}

	/**
	 * Start continuous tilting movement
	 */
	private startContinuousMovement(cameraId: string, increment: number): void {
		// Clear any existing interval
		this.stopMovement();

		const registry = CameraRegistry.getInstance();

		// Execute first tilt immediately
		this.tiltDown(cameraId, increment);

		// Then continue tilting at regular intervals (10 times per second)
		this.movementInterval = setInterval(() => {
			this.tiltDown(cameraId, increment);
		}, 100);
	}

	/**
	 * Stop continuous tilting movement
	 */
	private stopMovement(): void {
		if (this.movementInterval) {
			clearInterval(this.movementInterval);
			this.movementInterval = undefined;
		}
	}

	/**
	 * Execute a single tilt-down command
	 */
	private async tiltDown(cameraId: string, increment: number): Promise<void> {
		const registry = CameraRegistry.getInstance();
		const camera = registry.getCamera(cameraId);

		if (!camera || !camera.connected) {
			this.stopMovement();
			return;
		}

		try {
			// Read current pan/tilt position using callback-based API
			camera.device.controlTransfer(
				0xA1, // GET_CUR
				0x81, // request
				0x0D00, // Pan/Tilt selector
				0x0100, // interface 1
				8, // length
				(error, data) => {
					if (error) {
						streamDeck.logger.error(`Tilt down: Failed to read position for camera ${cameraId}:`, error);
						this.stopMovement();
						return;
					}

					if (!data || typeof data === 'number' || !Buffer.isBuffer(data) || data.length !== 8) {
						streamDeck.logger.error(`Tilt down: Expected 8 bytes buffer, got ${Buffer.isBuffer(data) ? data.length : typeof data}`);
						return;
					}

					// Decode current position (arc-seconds)
					const currentPan = data.readInt32LE(0);
					const currentTilt = data.readInt32LE(4);

					// Calculate new tilt position (down = decrease)
					const incrementArcSec = Math.round(increment * 3600);
					const newTilt = currentTilt - incrementArcSec;

					// Encode new position
					const writeBuffer = Buffer.alloc(8);
					writeBuffer.writeInt32LE(currentPan, 0);
					writeBuffer.writeInt32LE(newTilt, 4);

					// Send SET_CUR command
					camera.device.controlTransfer(
						0x21, // SET_CUR
						0x01, // request
						0x0D00, // Pan/Tilt selector
						0x0100, // interface 1
						writeBuffer,
						(writeError) => {
							if (writeError) {
								streamDeck.logger.error(`Tilt down: Failed to write position for camera ${cameraId}:`, writeError);
								this.stopMovement();
								return;
							}

							streamDeck.logger.debug(`Tilt down: ${currentTilt / 3600}° → ${newTilt / 3600}°`);
						}
					);
				}
			);
		} catch (error) {
			streamDeck.logger.error(`Tilt down failed for camera ${cameraId}:`, error);
			this.stopMovement();
		}
	}

	/**
	 * Update the button display with camera info
	 */
	private async updateDisplay(ev: WillAppearEvent<TiltDownSettings>): Promise<void> {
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

		await ev.action.setTitle(`${camera.friendlyName}\nTilt Down`);
	}
}
