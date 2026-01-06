import { action, KeyDownEvent, SingletonAction, WillAppearEvent, SendToPluginEvent } from "@elgato/streamdeck";
import streamDeck from "@elgato/streamdeck";
import type { JsonValue } from "@elgato/utils";
import { CameraRegistry } from "../camera-registry";

/**
 * Preset position data
 */
type PresetPosition = {
	pan: number;    // degrees
	tilt: number;   // degrees
	zoom: number;   // percentage (0-100)
};

/**
 * Settings for the preset action
 */
type PresetSettings = {
	cameraId?: string;
	presetName?: string;
	position?: PresetPosition;
};

/**
 * An action that recalls or saves a camera preset position
 */
@action({ UUID: "com.djhampson.ptz-controller.preset" })
export class Preset extends SingletonAction<PresetSettings> {
	/**
	 * When the action appears, show the current state
	 */
	override async onWillAppear(ev: WillAppearEvent<PresetSettings>): Promise<void> {
		await this.updateDisplay(ev);
	}

	/**
	 * Handle messages from the property inspector
	 */
	override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, PresetSettings>): Promise<void> {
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
		} else if (payload.event === 'saveCurrentPosition') {
			// Save current camera position to this preset
			await this.saveCurrentPosition(ev);
		}
	}

	/**
	 * When the button is pressed, recall the preset position
	 */
	override async onKeyDown(ev: KeyDownEvent<PresetSettings>): Promise<void> {
		const { cameraId, presetName = "Preset", position } = ev.payload.settings;

		if (!cameraId) {
			streamDeck.logger.warn("Preset: No camera selected");
			await ev.action.setTitle("No Camera\nSelected");
			return;
		}

		if (!position) {
			streamDeck.logger.warn("Preset: No position saved");
			await ev.action.setTitle(`${presetName}\nNot Set`);
			return;
		}

		const registry = CameraRegistry.getInstance();
		const camera = registry.getCamera(cameraId);

		if (!camera || !camera.connected) {
			streamDeck.logger.warn(`Preset: Camera ${cameraId} not connected`);
			await ev.action.setTitle("Camera\nOffline");
			return;
		}

		// Open camera if not already open
		if (!registry.openCamera(cameraId)) {
			streamDeck.logger.error(`Preset: Failed to open camera ${cameraId}`);
			await ev.action.setTitle("Camera\nError");
			return;
		}

		await ev.action.setTitle(`${presetName}\nRecalling...`);
		await this.recallPreset(cameraId, position, presetName, ev);
	}

	/**
	 * Save the current camera position to this preset
	 */
	private async saveCurrentPosition(ev: SendToPluginEvent<JsonValue, PresetSettings>): Promise<void> {
		const settings = await ev.action.getSettings();
		const { cameraId, presetName = "Preset" } = settings;

		if (!cameraId) {
			streamDeck.logger.warn("Preset save: No camera selected");
			return;
		}

		const registry = CameraRegistry.getInstance();
		const camera = registry.getCamera(cameraId);

		if (!camera || !camera.connected) {
			streamDeck.logger.warn(`Preset save: Camera ${cameraId} not connected`);
			return;
		}

		// Open camera if not already open
		if (!registry.openCamera(cameraId)) {
			streamDeck.logger.error(`Preset save: Failed to open camera ${cameraId}`);
			return;
		}

		try {
			// Read current pan/tilt position
			camera.device.controlTransfer(
				0xA1, // GET_CUR
				0x81, // request
				0x0D00, // Pan/Tilt selector
				0x0100, // interface 1
				8, // length
				(panTiltError, panTiltData) => {
					if (panTiltError || !panTiltData || typeof panTiltData === 'number' || !Buffer.isBuffer(panTiltData)) {
						streamDeck.logger.error(`Preset save: Failed to read pan/tilt:`, panTiltError);
						streamDeck.ui.sendToPropertyInspector({
							event: 'saveResult',
							success: false,
							message: 'Failed to read camera position'
						});
						return;
					}

					const panArcSec = panTiltData.readInt32LE(0);
					const tiltArcSec = panTiltData.readInt32LE(4);
					const pan = panArcSec / 3600;
					const tilt = tiltArcSec / 3600;

					// Read current zoom position
					camera.device.controlTransfer(
						0xA1, // GET_CUR
						0x81, // request
						0x0B00, // Zoom selector
						0x0100, // interface 1
						2, // length
						(zoomError, zoomData) => {
							if (zoomError || !zoomData || typeof zoomData === 'number' || !Buffer.isBuffer(zoomData)) {
								streamDeck.logger.error(`Preset save: Failed to read zoom:`, zoomError);
								streamDeck.ui.sendToPropertyInspector({
									event: 'saveResult',
									success: false,
									message: 'Failed to read zoom position'
								});
								return;
							}

							const zoom = zoomData.readUInt16LE(0);

							// Save position to settings
							const position: PresetPosition = { pan, tilt, zoom };
							ev.action.setSettings({
								...settings,
								position
							});

							streamDeck.logger.info(`Preset saved: ${presetName} - Pan: ${pan.toFixed(1)}°, Tilt: ${tilt.toFixed(1)}°, Zoom: ${zoom}%`);

							// Send success to property inspector
							streamDeck.ui.sendToPropertyInspector({
								event: 'saveResult',
								success: true,
								position
							});
						}
					);
				}
			);
		} catch (error) {
			streamDeck.logger.error(`Preset save failed:`, error);
			streamDeck.ui.sendToPropertyInspector({
				event: 'saveResult',
				success: false,
				message: 'Unexpected error'
			});
		}
	}

	/**
	 * Recall a preset position
	 */
	private async recallPreset(cameraId: string, position: PresetPosition, presetName: string, ev: KeyDownEvent<PresetSettings>): Promise<void> {
		const registry = CameraRegistry.getInstance();
		const camera = registry.getCamera(cameraId);

		if (!camera || !camera.connected) {
			return;
		}

		try {
			// Convert degrees to arc-seconds
			const panArcSec = Math.round(position.pan * 3600);
			const tiltArcSec = Math.round(position.tilt * 3600);

			// Set pan/tilt position
			const panTiltBuffer = Buffer.alloc(8);
			panTiltBuffer.writeInt32LE(panArcSec, 0);
			panTiltBuffer.writeInt32LE(tiltArcSec, 4);

			camera.device.controlTransfer(
				0x21, // SET_CUR
				0x01, // request
				0x0D00, // Pan/Tilt selector
				0x0100, // interface 1
				panTiltBuffer,
				(panTiltError) => {
					if (panTiltError) {
						streamDeck.logger.error(`Preset recall: Failed to set pan/tilt:`, panTiltError);
						ev.action.setTitle(`${presetName}\nError`);
						return;
					}

					streamDeck.logger.debug(`Preset recall: Pan/Tilt set to ${position.pan.toFixed(1)}°, ${position.tilt.toFixed(1)}°`);

					// Set zoom position (with small delay to avoid USB conflicts)
					setTimeout(() => {
						const zoomBuffer = Buffer.alloc(2);
						zoomBuffer.writeUInt16LE(Math.min(100, Math.max(0, position.zoom)), 0);

						camera.device.controlTransfer(
							0x21, // SET_CUR
							0x01, // request
							0x0B00, // Zoom selector
							0x0100, // interface 1
							zoomBuffer,
							(zoomError) => {
								if (zoomError) {
									streamDeck.logger.error(`Preset recall: Failed to set zoom:`, zoomError);
									ev.action.setTitle(`${presetName}\nError`);
									return;
								}

								streamDeck.logger.info(`Preset recalled: ${presetName} - Pan: ${position.pan.toFixed(1)}°, Tilt: ${position.tilt.toFixed(1)}°, Zoom: ${position.zoom}%`);
								ev.action.setTitle(`${presetName}\n✓ Recalled`);

								// Reset title after 2 seconds
								setTimeout(() => {
									ev.action.setTitle(presetName);
								}, 2000);
							}
						);
					}, 100);
				}
			);
		} catch (error) {
			streamDeck.logger.error(`Preset recall failed:`, error);
			await ev.action.setTitle(`${presetName}\nError`);
		}
	}

	/**
	 * Update the button display with preset info
	 */
	private async updateDisplay(ev: WillAppearEvent<PresetSettings>): Promise<void> {
		const { cameraId, presetName = "Preset", position } = ev.payload.settings;

		if (!cameraId) {
			await ev.action.setTitle("No Camera\nSelected");
			return;
		}

		if (!position) {
			await ev.action.setTitle(`${presetName}\nNot Set`);
			return;
		}

		const registry = CameraRegistry.getInstance();
		const camera = registry.getCamera(cameraId);

		if (!camera) {
			await ev.action.setTitle("Camera\nNot Found");
			return;
		}

		await ev.action.setTitle(presetName);
	}
}
