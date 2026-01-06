import { action, KeyDownEvent, SingletonAction, WillAppearEvent, SendToPluginEvent } from "@elgato/streamdeck";
import streamDeck from "@elgato/streamdeck";
import type { JsonValue } from "@elgato/utils";
import { CameraRegistry } from "../camera-registry";

/**
 * Settings for the camera status action
 */
type CameraStatusSettings = {
	cameraId?: string;
};

/**
 * An action that displays the connection status of a PTZ camera
 */
@action({ UUID: "com.djhampson.ptz-controller.camera-status" })
export class CameraStatus extends SingletonAction<CameraStatusSettings> {
	/**
	 * When the action appears, show the camera status
	 */
	override async onWillAppear(ev: WillAppearEvent<CameraStatusSettings>): Promise<void> {
		await this.updateDisplay(ev);
	}

	/**
	 * Handle messages from the property inspector
	 */
	override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, CameraStatusSettings>): Promise<void> {
		const payload = ev.payload as { event?: string };

		if (payload.event === 'getCameraList') {
			// Send camera list to property inspector
			const registry = CameraRegistry.getInstance();
			const cameras = registry.getAllCameras().map(camera => ({
				cameraId: camera.cameraId,
				friendlyName: camera.friendlyName,
				connected: camera.connected
			}));

			// Also send custom names map
			const customNames = Object.fromEntries(registry.getAllCustomNames());

			streamDeck.logger.info(`Sending camera list to property inspector: ${cameras.length} cameras`);

			// Send to property inspector using the SDK's ui controller
			await streamDeck.ui.sendToPropertyInspector({
				event: 'cameraList',
				cameras,
				customNames
			});
		} else if (payload.event === 'renameCamera') {
			// Handle camera rename request
			const renamePayload = payload as any;
			if (renamePayload.cameraId && renamePayload.newName) {
				const registry = CameraRegistry.getInstance();
				registry.setCustomName(renamePayload.cameraId, renamePayload.newName);
				streamDeck.logger.info(`Camera renamed via UI: ${renamePayload.cameraId} -> "${renamePayload.newName}"`);
			}
		}
	}

	/**
	 * When the button is pressed, refresh the camera scan
	 */
	override async onKeyDown(ev: KeyDownEvent<CameraStatusSettings>): Promise<void> {
		// Rescan for cameras
		const registry = CameraRegistry.getInstance();
		registry.scan();

		// Update display
		await this.updateDisplay(ev);
	}

	/**
	 * Update the button display with camera status
	 */
	private async updateDisplay(ev: WillAppearEvent<CameraStatusSettings> | KeyDownEvent<CameraStatusSettings>): Promise<void> {
		const registry = CameraRegistry.getInstance();
		const { cameraId } = ev.payload.settings;

		if (!cameraId) {
			// No camera selected
			await ev.action.setTitle("No Camera\nSelected");
			return;
		}

		const camera = registry.getCamera(cameraId);
		if (!camera) {
			// Camera not found
			await ev.action.setTitle(`Camera\nNot Found`);
			return;
		}

		if (camera.connected) {
			// Camera connected
			await ev.action.setTitle(`${camera.friendlyName}\n✓ Connected`);
		} else {
			// Camera disconnected
			await ev.action.setTitle(`${camera.friendlyName}\n✗ Offline`);
		}
	}
}
