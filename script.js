// The PeerJS script is now loaded via a regular <script> tag in index.html,
// which attaches the Peer constructor to the global window object.
const Peer = window.Peer;

const menu = document.getElementById('menu');
const fullscreen = document.getElementById('fullscreen');
const colorTiles = document.querySelectorAll('.color-tile');

// UI Elements for Settings
const settingsBtn = document.getElementById('settings-btn');
const settingsModal = document.getElementById('settings-modal');
const closeSettingsBtn = document.getElementById('close-settings-btn');
const qrCanvas = document.getElementById('qr-code');
const connectionStatusEl = document.getElementById('connection-status');

// New UI Elements for Mode Toggle
const modeToggleBtn = document.getElementById('mode-toggle-btn');
const modeIconEl = document.getElementById('mode-icon');

// New UI Elements for Gesture Toggle
const gestureToggleBtn = document.getElementById('gesture-toggle-btn');
const gestureIconEl = document.getElementById('gesture-icon');

// New UI Elements for Host Mode Setting
const hostModeSettingEl = document.getElementById('host-mode-setting');
const setHomeBtn = document.getElementById('set-home-btn');
const setWorkBtn = document.getElementById('set-work-btn');

let touchStartY = 0;
let touchEndY = 0;
let peer = null;
let conn = null; // Active DataConnection
let isHost = false;
let currentSelectedColor = 'none'; // Tracks the last color selected by THIS user
let remoteSelectedColor = 'none'; // Tracks the last color received from the peer
let currentMode = 'home'; // Defaults to Home
let currentGesture = 'combined_hands'; // Defaults to the first gesture: ✋

// Constants
const HOST_URL_BASE = 'https://mood.on.websim.com/?ID='; // Use fixed site URL as requested
const RECONNECT_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes

// Color map
const colors = {
    green: '#10b981',
    purple: '#8b5cf6',
    orange: '#f97316'
};

// Emoji map for fullscreen
const emojiMap = {
    green: '😀',
    purple: '🙁',
    orange: '😑'
};

// Gesture definitions
const GESTURES = ['combined_hands', 'hug', 'hands'];
const GESTURE_EMOJIS = {
    combined_hands: '✋🤚',
    hug: '🤗',
    hands: '🫂'
};

// --- Web Audio API Setup ---
let audioContext = null;
const soundBuffers = {};
const soundMap = {
    green: 'green_mood.mp3',
    purple: 'purple_mood.mp3',
    orange: 'orange_mood.mp3'
};

async function initializeAudio() {
    // Attempt to resume or initialize AudioContext
    
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        
        // Load sounds concurrently only if not loaded
        if (Object.keys(soundBuffers).length === 0) {
            console.log("Starting sound loading.");
            const loadPromises = Object.entries(soundMap).map(([mood, url]) => loadSound(mood, url));
            await Promise.all(loadPromises);
            console.log("All sounds loaded.");
        }
    }
    
    // Resume context if suspended (critical for mobile after user gesture)
    if (audioContext.state === 'suspended') {
        await audioContext.resume().catch(e => console.error("Failed to resume AudioContext:", e));
    }
}

async function loadSound(name, url) {
    try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        const arrayBuffer = await response.arrayBuffer();
        const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
        soundBuffers[name] = audioBuffer;
    } catch (error) {
        console.error(`Error loading sound ${url}:`, error);
    }
}

function playBuffer(buffer, gainValue = 1.0, absoluteStartTime = 0) {
    if (!audioContext || audioContext.state !== 'running') return;
    
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    
    const gainNode = audioContext.createGain();
    // Set gain immediately
    gainNode.gain.setValueAtTime(gainValue, audioContext.currentTime);
    
    source.connect(gainNode);
    gainNode.connect(audioContext.destination);
    
    // absoluteStartTime should be either 0 (start immediately) or audioContext.currentTime + delay
    source.start(absoluteStartTime);
}

function playSound(name) {
    const buffer = soundBuffers[name];
    if (!buffer) {
        console.warn(`Sound buffer for ${name} not found.`);
        return;
    }

    if (name === 'orange') {
        const loudGain = 2.0; // Louder volume requested (e.g., 200% gain)
        const delay = 0.15; // 150ms delay for the second playback
        
        // Play first sound burst
        playBuffer(buffer, loudGain, 0);
        
        // Play second sound burst, scheduled slightly later
        playBuffer(buffer, loudGain, audioContext.currentTime + delay);

    } else {
        // Standard single playback for others (default gain 1.0)
        playBuffer(buffer);
    }
}

// --- Mode UI Helpers ---
function updateHostModeSettingUI() {
    // Highlight the button corresponding to the current global mode
    if (setHomeBtn) setHomeBtn.classList.toggle('active', currentMode === 'home');
    if (setWorkBtn) setWorkBtn.classList.toggle('active', currentMode === 'work');
}

// Function to handle mode change and UI update
function setMode(newMode, notifyPeer = false) {
    if (newMode === currentMode) return;
    
    currentMode = newMode;
    
    // Update UI
    if (modeToggleBtn) modeToggleBtn.dataset.mode = newMode;
    if (modeIconEl) modeIconEl.textContent = newMode === 'home' ? '🏠' : '💼';
    
    // If Host, update the settings modal buttons
    if (isHost && hostModeSettingEl) {
        updateHostModeSettingUI();
    }
    
    console.log(`Mode toggled to: ${newMode}`);

    if (notifyPeer) {
        sendModeUpdate(newMode);
    }
}

function sendModeUpdate(mode) {
    if (conn && conn.open) {
        conn.send({ type: 'MODE_UPDATE', mode });
        console.log(`Sent mode update: ${mode}`);
    }
}

// New: Function to handle gesture change and UI update
function setGesture(newGesture, notifyPeer = false) {
    if (newGesture === currentGesture) return;

    currentGesture = newGesture;

    // Update UI
    if (gestureToggleBtn) {
        gestureToggleBtn.dataset.gesture = newGesture;
    }
    if (gestureIconEl) {
        gestureIconEl.textContent = GESTURE_EMOJIS[newGesture] || '❓';
    }

    console.log(`Gesture toggled to: ${newGesture}`);

    if (notifyPeer) {
        sendGestureUpdate(newGesture);
    }
}

function sendGestureUpdate(gesture) {
    if (conn && conn.open) {
        conn.send({ type: 'GESTURE_UPDATE', gesture });
        console.log(`Sent gesture update: ${gesture}`);
    }
}

// --- Settings UI Handlers ---
settingsBtn.addEventListener('click', () => {
    settingsModal.classList.remove('hidden');
    // Ensure QR code is generated/updated if Peer ID is available
    if (peer && peer.id) {
        generateQRCode(peer.id);
    }
});

closeSettingsBtn.addEventListener('click', () => {
    settingsModal.classList.add('hidden');
});

// New Mode Toggle Listener (Client only interaction)
if (modeToggleBtn) {
    modeToggleBtn.addEventListener('click', () => {
        // Only clients/peers control the primary mode toggle button
        if (isHost) return; 
        
        // Toggle state
        const newMode = currentMode === 'home' ? 'work' : 'home';
        setMode(newMode, true);
    });
}

// New Gesture Toggle Listener (Client only interaction)
if (gestureToggleBtn) {
    gestureToggleBtn.addEventListener('click', () => {
        // Only clients/peers control the gesture toggle button
        if (isHost) return;
        
        // Find next state
        const currentIndex = GESTURES.indexOf(currentGesture);
        const nextIndex = (currentIndex + 1) % GESTURES.length;
        const newGesture = GESTURES[nextIndex];
        
        setGesture(newGesture, true);
    });
}

// --- Host Mode Setting Listeners ---
if (setHomeBtn && setWorkBtn) {
    [setHomeBtn, setWorkBtn].forEach(btn => {
        btn.addEventListener('click', () => {
            if (!isHost) return;
            const newMode = btn.dataset.mode;
            // Host sets the default mode and broadcasts it
            setMode(newMode, true);
        });
    });
}

// --- PeerJS Logic ---

function setupPeerConnection(connection) {
    conn = connection;
    connectionStatusEl.textContent = `Connected to Peer: ${conn.peer}`;

    conn.on('data', handleData);
    conn.on('close', handleConnectionClose);
    conn.on('error', (err) => {
        console.error("Connection error:", err);
        connectionStatusEl.textContent = `Connection Error. Waiting...`;
    });
    
    // Send initial state upon connection, if a color has been selected
    if (currentSelectedColor !== 'none') {
        sendColorUpdate(currentSelectedColor);
    }
    
    // Send initial mode state
    sendModeUpdate(currentMode);

    // Send initial gesture state
    sendGestureUpdate(currentGesture);
}

async function handleData(data) {
    console.log("Received data:", data);
    
    if (data.type === 'COLOR_UPDATE') {
        // Ensure audio context is running before playing sound
        await initializeAudio();
        
        remoteSelectedColor = data.color;
        connectionStatusEl.textContent = `Connected (Peer Mood: ${remoteSelectedColor})`;
        showFullscreen(data.color);
        playSound(data.color);
        
    } else if (data.type === 'MODE_UPDATE') {
        // Handle incoming mode change. setMode handles local UI updates (including host settings UI).
        setMode(data.mode, false); 

    } else if (data.type === 'GESTURE_UPDATE') {
        // Handle incoming gesture change
        setGesture(data.gesture, false);

    } else if (data.type === 'RECONNECT' && !isHost) {
        console.log(`Received reconnection instruction. New ID: ${data.newId}`);
        connectionStatusEl.textContent = `Host changing ID. Reconnecting...`;
        
        // 1. Initiate connection using the new ID (initializePeer handles destroying the old one)
        initializePeer(data.newId);

        // 2. Update URL locally for persistence
        updateURLParameter(data.newId);
    }
}

function handleConnectionClose() {
    console.log("Connection closed.");
    conn = null;
    connectionStatusEl.textContent = isHost ? "Waiting for connections..." : "Connection lost. Please refresh with a new link.";
    
    // If we are the host, we should restart listening for new connections
    if (isHost && peer) {
        peer.on('connection', setupPeerConnection);
    }
}

function sendColorUpdate(color) {
    currentSelectedColor = color;
    if (conn && conn.open) {
        conn.send({ type: 'COLOR_UPDATE', color });
        console.log(`Sent color update: ${color}`);
    }
}

function generateRandomPeerId() {
    // Simple 6-character alphanumeric ID for readability
    return 'MOOD-' + Math.random().toString(36).substring(2, 8).toUpperCase();
}


function initializePeer(targetPeerId = null, forceHostId = null) {
    
    let localId;
    
    if (forceHostId) {
        isHost = true;
        localId = forceHostId;
    } else if (targetPeerId && targetPeerId.length > 0) {
        // Guest mode: We connect to someone else
        isHost = false;
        connectionStatusEl.textContent = `Attempting to connect to ${targetPeerId}...`;
        localId = undefined; // Let PeerJS assign a UUID
    } else {
        // Host mode: We generate a random ID for ourselves
        isHost = true;
        localId = generateRandomPeerId(); 
    }

    // Ensure previous peer is destroyed if this is a reconnection scenario
    if (peer && !peer.destroyed) {
        peer.destroy();
    }
    
    peer = new Peer(localId); 

    peer.on('open', (id) => {
        console.log('My Peer ID is: ' + id);
        generateQRCode(id);
        
        // Setup UI visibility based on role
        if (hostModeSettingEl) {
            if (isHost) {
                hostModeSettingEl.classList.remove('hidden');
                updateHostModeSettingUI(); // Ensure UI state matches currentMode upon open
            } else {
                hostModeSettingEl.classList.add('hidden');
            }
        }
        
        if (isHost) {
            connectionStatusEl.textContent = "Waiting for connections...";
            startReconnectionTimer(id);
            updateURLParameter(id); 
        } else if (targetPeerId) {
            // Guest mode: Initiate connection
            const newConn = peer.connect(targetPeerId);
            
            newConn.on('open', () => {
                setupPeerConnection(newConn);
            });
            newConn.on('error', (err) => {
                console.error("Connection attempt failed:", err);
                connectionStatusEl.textContent = `Failed to connect to ${targetPeerId}. Check ID.`;
            });
        }
    });

    peer.on('connection', setupPeerConnection);

    peer.on('error', (err) => {
        console.error('PeerJS Error:', err);
        connectionStatusEl.textContent = 'PeerJS initialization failed. Try refreshing.';
    });
}

// --- Reconnection Handling (Host only) ---
let reconnectionTimer;

function startReconnectionTimer(currentId) {
    if (!isHost) {
        if (reconnectionTimer) clearInterval(reconnectionTimer);
        return;
    }
    
    // Clear any existing timer specific to the old ID
    if (reconnectionTimer) clearInterval(reconnectionTimer);

    console.log(`Starting reconnection timer (30 mins). Current ID: ${currentId}`);

    reconnectionTimer = setInterval(() => {
        
        // 1. Generate new ID
        const newId = generateRandomPeerId();
        
        // If we have an active connection, notify them first
        if (conn && conn.open) {
            console.log(`30 min elapsed. Instructing peer to reconnect using new ID: ${newId}`);
            conn.send({ 
                type: 'RECONNECT', 
                newId: newId 
            });
        } else {
            console.log("30 min elapsed, no active connection.");
        }
        
        // 2. Self-reconnection cycle
        // Wait a moment for the message to send before destroying (if active)
        setTimeout(() => {
            connectionStatusEl.textContent = "Updating host ID. Reinitializing...";
            initializePeer(null, newId); 
        }, 500);
            
    }, RECONNECT_INTERVAL_MS);
}


// --- Utility Functions ---

function getUrlParameter(name) {
    name = name.replace(/[\[]/, '\\[').replace(/[\]]/, '\\]');
    const regex = new RegExp('[\\?&]' + name + '=([^&#]*)');
    const results = regex.exec(location.search);
    return results === null ? '' : decodeURIComponent(results[1].replace(/\+/g, ' '));
}

function updateURLParameter(id) {
    // Check if running in a context where history manipulation is possible
    if (window.history && window.history.pushState) {
        const url = new URL(window.location.href);
        url.searchParams.set('ID', id);
        window.history.pushState({}, '', url.toString());
    }
}

function generateQRCode(peerId) {
    // Only generate if the canvas element is ready
    if (!qrCanvas) return;

    // Use the user's required connection string format
    const finalConnectionUrl = `${HOST_URL_BASE}${peerId}`;

    new window.QRious({
        element: qrCanvas,
        value: finalConnectionUrl,
        size: 200,
        level: 'H'
    });
}

// --- Initialization ---

// 1. Check for existing ID in URL and initialize PeerJS
const initialPeerId = getUrlParameter('ID');
initializePeer(initialPeerId);

// Ensure UI reflects the default/initial mode and gesture
setMode(currentMode, false); 
setGesture(currentGesture, false); // Initialize gesture UI

// Initial state: Mode toggle should be hidden until fullscreen is active.
modeToggleBtn.classList.add('hidden');
// Initial state: Gesture toggle should be hidden until fullscreen is active.
gestureToggleBtn.classList.add('hidden');

const swipeHintEl = document.querySelector('.swipe-hint');
const isTouch = window.matchMedia('(pointer: coarse)').matches;
if (!isTouch) {
    fullscreen.addEventListener('click', hideFullscreen);
    if (swipeHintEl) swipeHintEl.textContent = 'Tap to return';
}

// Handle color tile clicks
colorTiles.forEach(tile => {
    tile.addEventListener('click', async () => {
        const color = tile.dataset.color;
        
        // Initialize audio context on click
        await initializeAudio();

        showFullscreen(color);
        sendColorUpdate(color); // Send update immediately
        playSound(color); // Play sound locally
    });
});

function showFullscreen(color) {
    fullscreen.style.backgroundColor = colors[color];
    // Set emoji (if known), else clear
    const emojiEl = document.querySelector('.fullscreen-emoji');
    if (emojiEl) emojiEl.textContent = (emojiMap[color] || '');
    menu.classList.add('hidden');
    fullscreen.classList.remove('hidden');
    
    // Show mode toggle button when in fullscreen mode, but ONLY for clients
    if (modeToggleBtn) {
        if (!isHost) {
            modeToggleBtn.classList.remove('hidden');
        } else {
            modeToggleBtn.classList.add('hidden');
        }
    }
    
    // Show gesture toggle button when in fullscreen mode, but ONLY for clients
    if (gestureToggleBtn) {
        if (!isHost) {
            gestureToggleBtn.classList.remove('hidden');
        } else {
            gestureToggleBtn.classList.add('hidden');
        }
    }
}

function hideFullscreen() {
    fullscreen.classList.add('hidden');
    menu.classList.remove('hidden');
    const emojiEl = document.querySelector('.fullscreen-emoji');
    if (emojiEl) emojiEl.textContent = '';
    
    // Hide mode toggle button when returning to menu
    modeToggleBtn.classList.add('hidden');
    // Hide gesture toggle button when returning to menu
    gestureToggleBtn.classList.add('hidden');
}

// Swipe up detection
fullscreen.addEventListener('touchstart', (e) => {
    touchStartY = e.touches[0].clientY;
}, { passive: true });

fullscreen.addEventListener('touchmove', (e) => {
    touchEndY = e.touches[0].clientY;
}, { passive: true });

fullscreen.addEventListener('touchend', () => {
    const swipeDistance = touchStartY - touchEndY;
    const minSwipeDistance = 50;
    
    if (swipeDistance > minSwipeDistance) {
        hideFullscreen();
    }
    
    touchStartY = 0;
    touchEndY = 0;
});