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
			}
		}
	};

	// Set initial values for increment and mode (don't depend on camera list)
	const incrementInput = document.getElementById('increment-input');
	if (savedSettings.increment) {
		incrementInput.value = savedSettings.increment;
	}

	const modeSelect = document.getElementById('mode-select');
	if (savedSettings.mode) {
		modeSelect.value = savedSettings.mode;
	}

	// Listen for changes
	document.getElementById('camera-select').addEventListener('change', function() {
		setSettings({
			cameraId: this.value,
			increment: parseInt(document.getElementById('increment-input').value) || 10,
			mode: document.getElementById('mode-select').value
		});
	});

	document.getElementById('increment-input').addEventListener('change', function() {
		setSettings({
			cameraId: document.getElementById('camera-select').value,
			increment: parseInt(this.value) || 10,
			mode: document.getElementById('mode-select').value
		});
	});

	document.getElementById('mode-select').addEventListener('change', function() {
		setSettings({
			cameraId: document.getElementById('camera-select').value,
			increment: parseInt(document.getElementById('increment-input').value) || 10,
			mode: this.value
		});
	});
}

function applyInitialSettings() {
	// Apply camera selection after dropdown is populated
	const cameraSelect = document.getElementById('camera-select');
	if (savedSettings.cameraId) {
		cameraSelect.value = savedSettings.cameraId;
	}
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
