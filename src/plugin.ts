import streamDeck from "@elgato/streamdeck";

import { IncrementCounter } from "./actions/increment-counter";
import { CameraStatus } from "./actions/camera-status";
import { PanLeft } from "./actions/pan-left";
import { PanRight } from "./actions/pan-right";
import { TiltUp } from "./actions/tilt-up";
import { TiltDown } from "./actions/tilt-down";
import { ZoomIn } from "./actions/zoom-in";
import { ZoomOut } from "./actions/zoom-out";
import { Preset } from "./actions/preset";
import { CameraRegistry } from "./camera-registry";

// We can enable "trace" logging so that all messages between the Stream Deck, and the plugin are recorded. When storing sensitive information
streamDeck.logger.setLevel("trace");

// Initialize the camera registry and scan for cameras
const registry = CameraRegistry.getInstance();
streamDeck.logger.info("Initializing PTZ Controller plugin...");

// Load custom camera names, then scan
(async () => {
	await registry.loadCustomNames();
	registry.scan();
	streamDeck.logger.info(`Found ${registry.getConnectedCameras().length} connected camera(s)`);
})();

// Register the increment action.
streamDeck.actions.registerAction(new IncrementCounter());

// Register the camera status action
streamDeck.actions.registerAction(new CameraStatus());

// Register pan/tilt actions
streamDeck.actions.registerAction(new PanLeft());
streamDeck.actions.registerAction(new PanRight());
streamDeck.actions.registerAction(new TiltUp());
streamDeck.actions.registerAction(new TiltDown());

// Register zoom actions
streamDeck.actions.registerAction(new ZoomIn());
streamDeck.actions.registerAction(new ZoomOut());

// Register preset action
streamDeck.actions.registerAction(new Preset());

// Finally, connect to the Stream Deck.
streamDeck.connect();

// Cleanup on shutdown
process.on("SIGTERM", () => {
	streamDeck.logger.info("Plugin shutting down...");
	registry.cleanup();
	process.exit(0);
});
