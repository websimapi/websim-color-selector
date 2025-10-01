const menu = document.getElementById('menu');
const fullscreen = document.getElementById('fullscreen');
const colorTiles = document.querySelectorAll('.color-tile');

let touchStartY = 0;
let touchEndY = 0;

// Color map
const colors = {
    green: '#10b981',
    purple: '#8b5cf6',
    orange: '#f97316'
};

// Handle color tile clicks
colorTiles.forEach(tile => {
    tile.addEventListener('click', () => {
        const color = tile.dataset.color;
        showFullscreen(color);
    });
});

function showFullscreen(color) {
    fullscreen.style.backgroundColor = colors[color];
    menu.classList.add('hidden');
    fullscreen.classList.remove('hidden');
}

function hideFullscreen() {
    fullscreen.classList.add('hidden');
    menu.classList.remove('hidden');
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

