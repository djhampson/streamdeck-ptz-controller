import * as usb from "usb";
import streamDeck from "@elgato/streamdeck";

// Yealink UVC86 identifiers
export const YEALINK_VID = 0x6993;
export const UVC86_PID = 0xB050;

/**
 * Information about a connected camera
 */
export interface CameraInfo {
	device: usb.Device;
	cameraId: string;
	friendlyName: string;
	busNumber: number;
	deviceAddress: number;
	connected: boolean;
}

/**
 * Callback for camera list changes
 */
export type CameraListChangeCallback = () => void;

/**
 * Singleton registry for managing multiple USB cameras
 */
export class CameraRegistry {
	private static instance: CameraRegistry;
	private cameras = new Map<string, CameraInfo>();
	private changeCallbacks: CameraListChangeCallback[] = [];
	private customNames = new Map<string, string>(); // cameraId -> custom name

	private constructor() {
		// Listen for USB device attach/detach events
		usb.usb.on("attach", this.handleDeviceAttach.bind(this));
		usb.usb.on("detach", this.handleDeviceDetach.bind(this));
	}

	static getInstance(): CameraRegistry {
		if (!CameraRegistry.instance) {
			CameraRegistry.instance = new CameraRegistry();
		}
		return CameraRegistry.instance;
	}

	/**
	 * Scan for all connected Yealink UVC86 cameras
	 */
	scan(): void {
		streamDeck.logger.info("Scanning for Yealink UVC86 cameras...");

		// Mark all cameras as disconnected
		for (const camera of this.cameras.values()) {
			camera.connected = false;
		}

		// Find all matching cameras
		const foundCameras = this.findAllCameras();
		streamDeck.logger.info(`Found ${foundCameras.length} camera(s)`);

		// Update registry
		for (const camera of foundCameras) {
			const existing = this.cameras.get(camera.cameraId);
			if (existing) {
				// Camera already known, update device handle and mark as connected
				existing.device = camera.device;
				existing.connected = true;
				existing.busNumber = camera.busNumber;
				existing.deviceAddress = camera.deviceAddress;
				streamDeck.logger.info(`Camera reconnected: ${camera.friendlyName} (${camera.cameraId})`);
			} else {
				// New camera
				this.cameras.set(camera.cameraId, camera);
				streamDeck.logger.info(`New camera detected: ${camera.friendlyName} (${camera.cameraId})`);
			}
		}

		// Log disconnected cameras
		for (const camera of this.cameras.values()) {
			if (!camera.connected) {
				streamDeck.logger.warn(`Camera disconnected: ${camera.friendlyName} (${camera.cameraId})`);
			}
		}
	}

	/**
	 * Find all connected Yealink UVC86 cameras
	 */
	private findAllCameras(): CameraInfo[] {
		const devices = usb.getDeviceList();
		const cameras: CameraInfo[] = [];

		let cameraIndex = 1;
		for (const device of devices) {
			const desc = device.deviceDescriptor;
			if (desc.idVendor === YEALINK_VID && desc.idProduct === UVC86_PID) {
				const cameraId = `bus-${device.busNumber}-device-${device.deviceAddress}`;

				// Use custom name if available, otherwise default to "Camera N"
				const customName = this.customNames.get(cameraId);
				const friendlyName = customName || `Camera ${cameraIndex}`;

				cameras.push({
					device,
					cameraId,
					friendlyName,
					busNumber: device.busNumber,
					deviceAddress: device.deviceAddress,
					connected: true
				});
				cameraIndex++;
			}
		}

		return cameras;
	}

	/**
	 * Get camera by ID
	 */
	getCamera(cameraId: string): CameraInfo | undefined {
		return this.cameras.get(cameraId);
	}

	/**
	 * Get all cameras (connected and disconnected)
	 */
	getAllCameras(): CameraInfo[] {
		// Clean up old disconnected cameras to avoid duplicates when USB addresses change
		this.cleanupDisconnectedCameras();
		return Array.from(this.cameras.values());
	}

	/**
	 * Remove disconnected cameras that are no longer needed
	 * This prevents accumulation of stale entries when USB addresses change on replug
	 */
	private cleanupDisconnectedCameras(): void {
		const toRemove: string[] = [];
		for (const [cameraId, camera] of this.cameras.entries()) {
			if (!camera.connected) {
				toRemove.push(cameraId);
			}
		}

		for (const cameraId of toRemove) {
			this.cameras.delete(cameraId);
			streamDeck.logger.debug(`Removed disconnected camera from registry: ${cameraId}`);
		}
	}

	/**
	 * Get only connected cameras
	 */
	getConnectedCameras(): CameraInfo[] {
		return Array.from(this.cameras.values()).filter(c => c.connected);
	}

	/**
	 * Register a callback to be notified when camera list changes
	 */
	onCameraListChange(callback: CameraListChangeCallback): void {
		this.changeCallbacks.push(callback);
	}

	/**
	 * Notify all registered callbacks that camera list changed
	 */
	private notifyCameraListChange(): void {
		for (const callback of this.changeCallbacks) {
			callback();
		}
	}

	/**
	 * Handle USB device attach event
	 */
	private handleDeviceAttach(device: usb.Device): void {
		const desc = device.deviceDescriptor;
		if (desc.idVendor === YEALINK_VID && desc.idProduct === UVC86_PID) {
			streamDeck.logger.info("Yealink UVC86 camera attached");
			this.scan();
			this.notifyCameraListChange();
		}
	}

	/**
	 * Handle USB device detach event
	 */
	private handleDeviceDetach(device: usb.Device): void {
		const desc = device.deviceDescriptor;
		if (desc.idVendor === YEALINK_VID && desc.idProduct === UVC86_PID) {
			streamDeck.logger.info("Yealink UVC86 camera detached");
			this.scan();
			this.notifyCameraListChange();
		}
	}

	/**
	 * Open a camera device
	 * IMPORTANT: Do NOT detach kernel driver or claim interface - preserves video streaming
	 */
	openCamera(cameraId: string): boolean {
		const camera = this.getCamera(cameraId);
		if (!camera || !camera.connected) {
			streamDeck.logger.error(`Cannot open camera ${cameraId}: not found or disconnected`);
			return false;
		}

		try {
			camera.device.open();
			streamDeck.logger.info(`Opened camera: ${camera.friendlyName} (${cameraId})`);

			// CRITICAL: Do NOT detach kernel driver or claim interface
			// This preserves OBS/vMix compatibility
			// Control transfers work without claiming the interface

			return true;
		} catch (error) {
			streamDeck.logger.error(`Failed to open camera ${cameraId}:`, error);
			return false;
		}
	}

	/**
	 * Close a camera device
	 */
	closeCamera(cameraId: string): void {
		const camera = this.getCamera(cameraId);
		if (!camera) {
			return;
		}

		try {
			camera.device.close();
			streamDeck.logger.info(`Closed camera: ${camera.friendlyName} (${cameraId})`);
		} catch (error) {
			streamDeck.logger.error(`Failed to close camera ${cameraId}:`, error);
		}
	}

	/**
	 * Set a custom friendly name for a camera
	 */
	setCustomName(cameraId: string, customName: string): void {
		this.customNames.set(cameraId, customName);

		// Update the camera's friendly name if it exists
		const camera = this.cameras.get(cameraId);
		if (camera) {
			camera.friendlyName = customName;
			streamDeck.logger.info(`Camera renamed: ${cameraId} -> "${customName}"`);
		}

		// Save to global settings
		this.saveCustomNames();

		// Notify listeners
		this.notifyCameraListChange();
	}

	/**
	 * Get the custom name for a camera (or default)
	 */
	getCustomName(cameraId: string): string | undefined {
		return this.customNames.get(cameraId);
	}

	/**
	 * Load custom names from global settings
	 */
	async loadCustomNames(): Promise<void> {
		try {
			const settings = await streamDeck.settings.getGlobalSettings();
			const names = (settings as any).cameraNames;

			if (names && typeof names === 'object') {
				this.customNames = new Map(Object.entries(names));
				streamDeck.logger.info(`Loaded ${this.customNames.size} custom camera name(s)`);

				// Apply names to existing cameras
				for (const [cameraId, customName] of this.customNames.entries()) {
					const camera = this.cameras.get(cameraId);
					if (camera) {
						camera.friendlyName = customName as string;
					}
				}
			}
		} catch (error) {
			streamDeck.logger.error("Failed to load custom camera names:", error);
		}
	}

	/**
	 * Save custom names to global settings
	 */
	private async saveCustomNames(): Promise<void> {
		try {
			const namesObject = Object.fromEntries(this.customNames);
			await streamDeck.settings.setGlobalSettings({
				cameraNames: namesObject
			});
			streamDeck.logger.debug("Saved custom camera names to global settings");
		} catch (error) {
			streamDeck.logger.error("Failed to save custom camera names:", error);
		}
	}

	/**
	 * Get all custom names
	 */
	getAllCustomNames(): Map<string, string> {
		return new Map(this.customNames);
	}

	/**
	 * Cleanup - close all cameras
	 */
	cleanup(): void {
		streamDeck.logger.info("Cleaning up camera registry...");
		for (const camera of this.cameras.values()) {
			if (camera.connected) {
				this.closeCamera(camera.cameraId);
			}
		}
		this.cameras.clear();
	}
}
