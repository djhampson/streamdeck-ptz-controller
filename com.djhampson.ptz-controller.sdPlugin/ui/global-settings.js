let websocket = null;
let uuid = null;

function connectElgatoStreamDeckSocket(inPort, inUUID, inRegisterEvent, inInfo, inActionInfo) {
	uuid = inUUID;

	websocket = new WebSocket('ws://127.0.0.1:' + inPort);

	websocket.onopen = function() {
		const json = {
			event: inRegisterEvent,
			uuid: uuid
		};
		websocket.send(JSON.stringify(json));

		// Request camera list from plugin
		requestCameraList();
	};

	websocket.onmessage = function(evt) {
		const jsonObj = JSON.parse(evt.data);

		if (jsonObj.event === 'sendToPropertyInspector') {
			const payload = jsonObj.payload;
			if (payload.event === 'cameraList') {
				updateCameraList(payload.cameras, payload.customNames);
			}
		}
	};

	// Refresh button
	document.getElementById('refresh-button').addEventListener('click', function() {
		requestCameraList();
	});
}

function requestCameraList() {
	if (websocket) {
		const json = {
			event: 'sendToPlugin',
			context: uuid,
			payload: {
				event: 'getCameraList'
			}
		};
		websocket.send(JSON.stringify(json));
	}
}

function updateCameraList(cameras, customNames) {
	const container = document.getElementById('camera-list');

	if (!cameras || cameras.length === 0) {
		container.innerHTML = '<div style="color: #999; text-align: center; padding: 20px;">No cameras detected. Connect a Yealink UVC86 camera and click Refresh.</div>';
		return;
	}

	// Build camera list HTML
	let html = '';
	cameras.forEach(camera => {
		const statusClass = camera.connected ? 'status-connected' : 'status-offline';
		const statusText = camera.connected ? 'Connected' : 'Offline';
		const customName = customNames && customNames[camera.cameraId] ? customNames[camera.cameraId] : camera.friendlyName;

		html += `
			<div class="camera-item">
				<div class="camera-label">
					<div class="camera-id">${camera.cameraId}</div>
					<span class="status-badge ${statusClass}">${statusText}</span>
				</div>
				<input
					type="text"
					class="sdpi-item-value camera-name-input"
					data-camera-id="${camera.cameraId}"
					value="${customName}"
					placeholder="e.g., Stage Left"
				>
			</div>
		`;
	});

	container.innerHTML = html;

	// Add change listeners to all inputs
	const inputs = container.querySelectorAll('.camera-name-input');
	inputs.forEach(input => {
		input.addEventListener('change', function() {
			const cameraId = this.getAttribute('data-camera-id');
			const newName = this.value.trim() || this.placeholder;

			// Send rename command to plugin
			renameCamera(cameraId, newName);
		});
	});
}

function renameCamera(cameraId, newName) {
	if (websocket) {
		const json = {
			event: 'sendToPlugin',
			context: uuid,
			payload: {
				event: 'renameCamera',
				cameraId: cameraId,
				newName: newName
			}
		};
		websocket.send(JSON.stringify(json));
	}
}
