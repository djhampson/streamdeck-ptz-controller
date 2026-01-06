let websocket = null;
let uuid = null;
let actionInfo = {};
let savedSettings = {};

function connectElgatoStreamDeckSocket(inPort, inUUID, inRegisterEvent, inInfo, inActionInfo) {
	console.log('connectElgatoStreamDeckSocket called', inPort, inUUID);
	uuid = inUUID;
	actionInfo = JSON.parse(inActionInfo);
	console.log('Action info:', actionInfo);

	// Save settings to apply after camera list loads
	if (actionInfo.payload && actionInfo.payload.settings) {
		savedSettings = actionInfo.payload.settings;
	}

	websocket = new WebSocket('ws://127.0.0.1:' + inPort);

	websocket.onopen = function() {
		console.log('WebSocket opened');
		const json = {
			event: inRegisterEvent,
			uuid: uuid
		};
		websocket.send(JSON.stringify(json));
		console.log('Sent registration:', json);

		// Request camera list from plugin
		console.log('Requesting camera list...');
		sendToPlugin({ event: 'getCameraList' });
	};

	websocket.onmessage = function(evt) {
		console.log('Received message:', evt.data);
		const jsonObj = JSON.parse(evt.data);

		if (jsonObj.event === 'sendToPropertyInspector') {
			console.log('sendToPropertyInspector event:', jsonObj.payload);
			const payload = jsonObj.payload;
			if (payload.event === 'cameraList') {
				console.log('Got camera list:', payload.cameras);
				updateCameraDropdown(payload.cameras);
				// Apply saved settings after dropdown is populated
				applyInitialSettings();
			}
		}
	};

	// Listen for dropdown changes
	const select = document.getElementById('camera-select');
	select.addEventListener('change', function() {
		const settings = {
			cameraId: this.value
		};
		setSettings(settings);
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
		console.log('Sending to plugin:', json);
		websocket.send(JSON.stringify(json));
	} else {
		console.error('WebSocket not connected');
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
