let websocket = null;
let uuid = null;
let actionInfo = {};
let savedSettings = {};

function connectElgatoStreamDeckSocket(inPort, inUUID, inRegisterEvent, inInfo, inActionInfo) {
	uuid = inUUID;
	actionInfo = JSON.parse(inActionInfo);

	// Save settings to apply after camera list loads
	if (actionInfo.payload && actionInfo.payload.settings) {
		savedSettings = actionInfo.payload.settings;
	}

	websocket = new WebSocket('ws://127.0.0.1:' + inPort);

	websocket.onopen = function() {
		const json = {
			event: inRegisterEvent,
			uuid: uuid
		};
		websocket.send(JSON.stringify(json));

		// Request camera list from plugin
		sendToPlugin({ event: 'getCameraList' });
	};

	websocket.onmessage = function(evt) {
		const jsonObj = JSON.parse(evt.data);

		if (jsonObj.event === 'sendToPropertyInspector') {
			const payload = jsonObj.payload;
			if (payload.event === 'cameraList') {
				updateCameraDropdown(payload.cameras);
				// Apply saved settings after dropdown is populated
				applyInitialSettings();
			} else if (payload.event === 'saveResult') {
				handleSaveResult(payload);
			}
		}
	};

	// Set initial values for preset name
	const presetNameInput = document.getElementById('preset-name-input');
	if (savedSettings.presetName) {
		presetNameInput.value = savedSettings.presetName;
	}

	// Update position display
	updatePositionDisplay(savedSettings.position);

	// Listen for changes
	document.getElementById('camera-select').addEventListener('change', function() {
		const cameraId = this.value;
		setSettings({
			cameraId: cameraId,
			presetName: document.getElementById('preset-name-input').value || 'Preset',
			position: savedSettings.position
		});

		// Enable/disable save button based on camera selection
		document.getElementById('save-button').disabled = !cameraId;
	});

	document.getElementById('preset-name-input').addEventListener('change', function() {
		setSettings({
			cameraId: document.getElementById('camera-select').value,
			presetName: this.value || 'Preset',
			position: savedSettings.position
		});
	});

	document.getElementById('save-button').addEventListener('click', function() {
		const statusMessage = document.getElementById('status-message');
		statusMessage.className = 'status-message';
		statusMessage.textContent = 'Saving current position...';
		statusMessage.style.display = 'block';

		// Request plugin to save current position
		sendToPlugin({ event: 'saveCurrentPosition' });
	});
}

function applyInitialSettings() {
	// Apply camera selection after dropdown is populated
	const cameraSelect = document.getElementById('camera-select');
	if (savedSettings.cameraId) {
		cameraSelect.value = savedSettings.cameraId;
	}

	// Enable/disable save button based on camera selection
	document.getElementById('save-button').disabled = !savedSettings.cameraId;
}

function sendToPlugin(payload) {
	if (websocket) {
		const json = {
			action: actionInfo.action,
			event: 'sendToPlugin',
			context: uuid,
			payload: payload
		};
		websocket.send(JSON.stringify(json));
	}
}

function setSettings(payload) {
	if (websocket) {
		// Update saved settings
		savedSettings = payload;

		const json = {
			event: 'setSettings',
			context: uuid,
			payload: payload
		};
		websocket.send(JSON.stringify(json));
	}
}

function updateCameraDropdown(cameras) {
	const select = document.getElementById('camera-select');

	// Clear existing options
	select.innerHTML = '';

	if (!cameras || cameras.length === 0) {
		const option = document.createElement('option');
		option.value = '';
		option.textContent = 'No cameras detected';
		select.appendChild(option);
		return;
	}

	// Add "Select a camera" option
	const defaultOption = document.createElement('option');
	defaultOption.value = '';
	defaultOption.textContent = 'Select a camera...';
	select.appendChild(defaultOption);

	// Add camera options
	cameras.forEach(camera => {
		const option = document.createElement('option');
		option.value = camera.cameraId;
		option.textContent = `${camera.friendlyName} (${camera.connected ? 'Connected' : 'Offline'})`;
		select.appendChild(option);
	});
}

function updatePositionDisplay(position) {
	const display = document.getElementById('position-display');

	if (!position) {
		display.textContent = 'No position saved';
		return;
	}

	display.textContent = `Pan: ${position.pan.toFixed(1)}°, Tilt: ${position.tilt.toFixed(1)}°, Zoom: ${position.zoom}%`;
}

function handleSaveResult(payload) {
	const statusMessage = document.getElementById('status-message');

	if (payload.success) {
		statusMessage.className = 'status-message success';
		statusMessage.textContent = '✓ Position saved successfully!';

		// Update position display
		updatePositionDisplay(payload.position);

		// Update saved settings
		savedSettings.position = payload.position;

		// Hide success message after 3 seconds
		setTimeout(() => {
			statusMessage.style.display = 'none';
		}, 3000);
	} else {
		statusMessage.className = 'status-message error';
		statusMessage.textContent = `✗ Save failed: ${payload.message || 'Unknown error'}`;

		// Hide error message after 5 seconds
		setTimeout(() => {
			statusMessage.style.display = 'none';
		}, 5000);
	}
}
