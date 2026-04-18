const API_URL = 'http://localhost:3000/api';

// Global State
let userLocation = null;
let map, userMarker, locationWatchId;
let currentUserId = localStorage.getItem('userId') || null;

// DOM Elements
const onboardingView = document.getElementById('onboardingView');
const mainAppView = document.getElementById('mainAppView');
const registrationForm = document.getElementById('registrationForm');

const avatarDisplay = document.getElementById('avatarDisplay');
const locationStatus = document.getElementById('locationStatus');
const sosButton = document.getElementById('sosButton');

const toast = document.getElementById('toast');
const toastMessage = document.getElementById('toastMessage');

// New Elements
const sidebarToggleBtn = document.getElementById('sidebarToggleBtn');
const closeSidebarBtn = document.getElementById('closeSidebarBtn');
const sidebar = document.getElementById('sidebar');
const addContactBtn = document.getElementById('addContactBtn');
const emergencyContactsWrapper = document.getElementById('emergencyContactsWrapper');
const reportForm = document.getElementById('reportForm');

// Initial Load
document.addEventListener('DOMContentLoaded', () => {
    // Determine which view to show
    if (currentUserId) {
        showApp();
    } else {
        showOnboarding();
    }

    // Bind Recalibrate Button
    document.getElementById('recalibrateBtn').addEventListener('click', () => {
        acquireLocation(true);
    });

    if (sidebarToggleBtn && sidebar) {
        sidebarToggleBtn.addEventListener('click', () => sidebar.classList.add('open'));
    }
    if (closeSidebarBtn && sidebar) {
        closeSidebarBtn.addEventListener('click', () => sidebar.classList.remove('open'));
    }

    let contactCount = 1;
    if (addContactBtn) {
        addContactBtn.addEventListener('click', () => {
            if (contactCount >= 5) {
                alert('You can only add up to 5 emergency contacts.');
                return;
            }
            contactCount++;
            const newHtml = `
                <div class="emergency-contact-item" style="animation: fadeUp 0.3s;">
                    <div class="divider"><span>Emergency Contact ${contactCount}</span></div>
                    <div class="form-row">
                        <div class="form-group half">
                            <label>Name</label>
                            <input type="text" class="contactName" placeholder="Name" required>
                        </div>
                        <div class="form-group half">
                            <label>Phone</label>
                            <input type="tel" class="contactPhone" placeholder="Phone" required>
                        </div>
                    </div>
                </div>
            `;
            emergencyContactsWrapper.insertAdjacentHTML('beforeend', newHtml);
        });
    }
});

// --- View Router ---
function showOnboarding() {
    onboardingView.classList.remove('hidden');
    mainAppView.classList.add('hidden');
}

function showApp() {
    onboardingView.classList.add('hidden');
    mainAppView.classList.remove('hidden');
    
    // Set Avatar initialized by User Name in localstorage if available
    const savedName = localStorage.getItem('userName');
    if (savedName) {
        avatarDisplay.textContent = savedName.charAt(0).toUpperCase();
    }

    // Initialize Map module only when app is visible
    if(!map) initMap();
    acquireLocation();
}

function confirmLogout() {
    if(confirm('Are you sure you want to stop tracking and exit?')) {
        localStorage.removeItem('userId');
        localStorage.removeItem('userName');
        location.reload();
    }
}

// --- Registration Logic ---
registrationForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const btn = document.getElementById('submitRegBtn');
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Processing...</span>';
    btn.disabled = true;

    const formatPhone = (num) => {
        let clean = num.trim();
        return clean.startsWith('+') ? clean : '+91' + clean;
    };

    const nameNodes = document.querySelectorAll('.contactName');
    const phoneNodes = document.querySelectorAll('.contactPhone');
    const emergencyContacts = [];
    for(let i=0; i<nameNodes.length; i++) {
        if(nameNodes[i].value.trim() && phoneNodes[i].value.trim()) {
            emergencyContacts.push({
                name: nameNodes[i].value.trim(),
                phone: formatPhone(phoneNodes[i].value)
            });
        }
    }

    const payload = {
        name: document.getElementById('userName').value,
        phone: formatPhone(document.getElementById('userPhone').value),
        emergencyContacts: emergencyContacts
    };
    
    try {
        const response = await fetch(`${API_URL}/users`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        
        if (!response.ok) throw new Error('API Rejection');
        
        const data = await response.json();
        
        // Save Context
        currentUserId = data.user._id;
        localStorage.setItem('userId', currentUserId);
        localStorage.setItem('userName', payload.name);
        
        showToast('Registration Successful!');
        setTimeout(() => showApp(), 800); // Smooth transition delay

    } catch (error) {
        console.error(error);
        alert('Failed to register. Make sure server is running.');
    } finally {
        btn.innerHTML = '<span>Enter SafeTour</span><i class="fa-solid fa-arrow-right"></i>';
        btn.disabled = false;
    }
});

// --- Map Module ---
function initMap() {
    // Default to central India
    const defaultLoc = [20.5937, 78.9629]; 
    map = L.map('map').setView(defaultLoc, 5);
    
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19
    }).addTo(map);
}

const customIcon = (color) => L.divIcon({
    className: 'custom-div-icon',
    html: `<div style="background-color:${color};width:16px;height:16px;border-radius:50%;border:2px solid white;box-shadow:0 0 10px ${color}"></div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10]
});

// --- Location Module (Robust Tracking) ---
function acquireLocation(forceManual = false) {
    if (!navigator.geolocation) {
        updateLocStatus('GPS Not Supported', 'error');
        return;
    }

    if (forceManual) {
        updateLocStatus('Recalibrating...', 'loading');
    }

    // Step 1: Get single accurate position quickly
    navigator.geolocation.getCurrentPosition(
        (pos) => handlePosition(pos, forceManual),
        (err) => handleLocationError(err),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );

    // Step 2: Set up Watcher for ongoing movement
    if(!locationWatchId) {
        locationWatchId = navigator.geolocation.watchPosition(
            (pos) => handlePosition(pos, false), // don't zoom automatically on watch updates
            (err) => console.log('Watch error ignored to prevent UI thrashing', err),
            { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
        );
    }
}

function handlePosition(position, zoomMap = true) {
    const lat = position.coords.latitude;
    const lng = position.coords.longitude;
    userLocation = { lat, lng };
    
    updateLocStatus(`Acquired: Acc ±${Math.round(position.coords.accuracy)}m`, 'success');
    
    if (zoomMap) map.setView([lat, lng], 15);
    
    if (userMarker) {
        userMarker.setLatLng([lat, lng]);
    } else {
        userMarker = L.marker([lat, lng], { icon: customIcon('#3b82f6') })
            .addTo(map)
            .bindPopup('You are here')
            .openPopup();
    }

    if (!window._locationContextFetched) {
        window._locationContextFetched = true;
        fetchLocationContext(lat, lng);
    }
}

async function fetchLocationContext(lat, lng) {
    try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json`);
        const data = await res.json();
        const address = data.address || {};
        const state = address.state || address.city || address.town || address.county || "Unknown Area";
        
        document.getElementById('locationContextLabel').textContent = `(in ${state})`;
        updateDosAndDonts(state);
    } catch(err) {
        console.error("Reverse geocoding error:", err);
    }
}

function updateDosAndDonts(locationStr) {
    const dosList = document.getElementById('dynamicDos');
    const dontsList = document.getElementById('dynamicDonts');
    if (!dosList || !dontsList) return;
    
    const loc = locationStr.toLowerCase();
    
    let dos = ['Keep copies of documents', 'Use registered taxis', 'Respect local culture'];
    let donts = ['Don’t share personal info', 'Avoid unknown shortcuts', 'Don’t carry large cash'];
    
    if (loc.includes('goa') || loc.includes('kerala') || loc.includes('beach') || loc.includes('coastal') || loc.includes('mumbai')) {
        dos.push('Swim only in designated safe zones');
        donts = ['Do not drink alcohol on beaches', 'Don’t swim during high tide', 'Avoid swimming at night'];
    } else if (loc.includes('delhi') || loc.includes('city') || loc.includes('urban') || loc.includes('bengaluru')) {
        dos = ['Use metro and verified cabs', 'Keep belongings secure in crowds', 'Stay alert at railway stations'];
        donts.push('Avoid unlit alleys at night');
    } else if (loc.includes('himachal') || loc.includes('kashmir') || loc.includes('uttarakhand') || loc.includes('mountain') || loc.includes('sikkim')) {
        dos = ['Acclimatize properly', 'Check weather before trekking', 'Carry warm clothing'];
        donts = ['Do not trek without a local guide', 'Avoid late driving on hills'];
    }

    dosList.innerHTML = dos.map(d => `<li>${d}</li>`).join('');
    dontsList.innerHTML = donts.map(d => `<li>${d}</li>`).join('');
}

function handleLocationError(err) {
    console.error('Location Error:', err);
    updateLocStatus('Failed to locate. Tap target to retry.', 'error');
}

function updateLocStatus(msg, state) {
    locationStatus.style.display = 'block';
    if(state === 'loading') {
        locationStatus.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${msg}`;
        locationStatus.style.borderColor = 'var(--primary)';
        locationStatus.style.color = 'var(--primary)';
    } else if (state === 'success') {
        locationStatus.innerHTML = `<i class="fa-solid fa-location-dot"></i> ${msg}`;
        locationStatus.style.borderColor = 'var(--success)';
        locationStatus.style.color = 'var(--success)';
        setTimeout(() => { locationStatus.style.display = 'none'; }, 3000); // Hide after 3s
    } else {
        locationStatus.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> ${msg}`;
        locationStatus.style.borderColor = 'var(--danger)';
        locationStatus.style.color = 'var(--danger)';
    }
}

// --- SOS Logic ---
sosButton.addEventListener('click', async () => {
    if (!userLocation) {
        alert('Waiting for GPS lock. Please ensure location is enabled.');
        return;
    }
    
    // UI Feedback
    sosButton.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>SENDING...</span>';
    sosButton.disabled = true;

    try {
        const response = await fetch(`${API_URL}/sos`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                userId: currentUserId,
                latitude: userLocation.lat,
                longitude: userLocation.lng
            })
        });

        if (!response.ok) throw new Error('API failure');
        
        const data = await response.json();
        
        showToast('SOS ALERTS SENT SECURELY!');
        
        // Immediate Dialer Prompt
        if (data.contacts && data.contacts.length > 0) {
            const phones = data.contacts.map(c => c.phone).join(',');
            const body = encodeURIComponent(`Emergency SOS! I need immediate help. My accurate location is ${userLocation.lat.toFixed(5)}, ${userLocation.lng.toFixed(5)}. Map link: https://www.google.com/maps/search/?api=1&query=${userLocation.lat},${userLocation.lng}`);
            setTimeout(() => {
                if(confirm(`Local SOS successfully triggered! Would you like to open your SMS app natively to text your contacts securely?`)) {
                    window.location.href = `sms:${phones}?body=${body}`;
                }
            }, 500); // small delay to let toast render
        }
    } catch (error) {
        console.error(error);
        alert('Failed to communicate with server. Dial 112 directly!');
        window.location.href = 'tel:112';
    } finally {
        sosButton.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> <span>SEND SOS</span>';
        sosButton.disabled = false;
    }
});

// Utilities
function showToast(message) {
    toastMessage.textContent = message;
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('hidden'), 4000);
}
// Smooth Navigation interaction
document.querySelectorAll('.nav-item').forEach(el => {
    if(!el.classList.contains('nav-item-center')) {
        el.addEventListener('click', function() {
            if(this.getAttribute('href') !== '#') {
                document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
                this.classList.add('active');
            }
        });
    }
});

// --- Profile Modal Logic ---
const profileModal = document.getElementById('profileModal');
function openProfile() {
    profileModal.classList.remove('hidden');
    document.getElementById('profileContent').innerHTML = `
        <div style="background:rgba(255,255,255,0.05); padding:20px; border-radius:10px;">
            <p style="margin-bottom:10px;"><i class="fa-solid fa-user" style="color:var(--primary); margin-right:10px;"></i><strong>Name:</strong> ${localStorage.getItem('userName') || 'Tourist'}</p>
            <p><i class="fa-solid fa-shield-check" style="color:var(--success); margin-right:10px;"></i><strong>Status:</strong> <span class="text-success">Active & Protected</span></p>
        </div>
    `;
}
function closeProfile() {
    profileModal.classList.add('hidden');
}

// --- Quiz Logic ---
function checkQuiz(ans) {
    const res = document.getElementById("quizResult");
    res.classList.remove('hidden');
    if (ans === "report") {
        res.innerHTML = "✅ Correct! Reporting immediately helps local authorities recover items quickly.";
        res.style.color = "var(--success)";
        res.style.backgroundColor = "rgba(16, 185, 129, 0.1)";
    } else {
        res.innerHTML = "❌ Highly Unsafe! Always report lost items or threats to the nearest tourist police station immediately.";
        res.style.color = "var(--danger)";
        res.style.backgroundColor = "rgba(239, 68, 68, 0.1)";
    }
}

// --- Report Form Logic ---
if (reportForm) {
    reportForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!userLocation) {
            alert('Waiting for GPS lock. Please ensure location is enabled to submit a report.');
            return;
        }
        
        const btn = document.getElementById('submitReportBtn');
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Submitting...';
        btn.disabled = true;

        try {
            const payload = {
                title: document.getElementById('reportTitle').value,
                description: document.getElementById('reportDesc').value,
                severity: document.getElementById('reportSeverity').value,
                latitude: userLocation.lat,
                longitude: userLocation.lng
            };
            const response = await fetch(`${API_URL}/reports`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (!response.ok) throw new Error('API failure');
            
            showToast('Report submitted successfully. Thank you!');
            reportForm.reset();
            
            // Auto close sidebar if open on mobile
            if(sidebar) sidebar.classList.remove('open');
        } catch(error) {
            console.error(error);
            alert('Failed to submit report. Please try again later.');
        } finally {
            btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Submit Report';
            btn.disabled = false;
        }
    });
}
