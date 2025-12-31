document.addEventListener('DOMContentLoaded', () => {
    // State
    let currentRaceData = null;
    let telemetryData = null;
    let isPlaying = false;
    let playbackSpeed = 1;
    let currentTimeIndex = 0;
    let playbackInterval = null;
    let selectedDriver = null;
    let driverColors = {};

    // DOM Elements
    const yearSelect = document.getElementById('year-select');
    const raceSelect = document.getElementById('race-select');
    const loadBtn = document.getElementById('load-race-btn');
    const playBtn = document.getElementById('btn-play');
    const slider = document.getElementById('timeline-slider');
    const speedSelect = document.getElementById('speed-select');
    const loadingOverlay = document.getElementById('loading-overlay');
    const leaderboardList = document.getElementById('leaderboard-list');

    // Initialize
    fetchRaces(yearSelect.value);

    // Event Listeners
    yearSelect.addEventListener('change', (e) => fetchRaces(e.target.value));

    loadBtn.addEventListener('click', loadSession);

    playBtn.addEventListener('click', togglePlayback);

    speedSelect.addEventListener('change', (e) => {
        playbackSpeed = parseInt(e.target.value);
        if (isPlaying) {
            stopPlayback();
            startPlayback();
        }
    });

    slider.addEventListener('input', (e) => {
        currentTimeIndex = parseInt(e.target.value);
        updateVisualization(currentTimeIndex);
    });

    // Functions
    async function fetchRaces(year) {
        try {
            const response = await fetch(`/api/races/${year}`);
            const races = await response.json();

            raceSelect.innerHTML = '<option value="" disabled selected>Select Grand Prix</option>';
            races.forEach(race => {
                const option = document.createElement('option');
                option.value = race.RoundNumber;
                option.textContent = `${race.EventName} - ${new Date(race.EventDate).toLocaleDateString()}`;
                raceSelect.appendChild(option);
            });
        } catch (error) {
            console.error('Error fetching races:', error);
        }
    }

    async function loadSession() {
        const year = yearSelect.value;
        const round = raceSelect.value;

        if (!round) return;

        showLoading(true);

        try {
            // 1. Load Session Info & Track
            const sessionResponse = await fetch(`/api/session/${year}/${round}/R`);
            const sessionData = await sessionResponse.json();

            if (sessionData.error) throw new Error(sessionData.error);

            document.getElementById('current-session-name').textContent = sessionData.event_name;

            // Setup Drivers
            setupDrivers(sessionData.drivers);

            // Draw Track
            drawTrack(sessionData.track_data);

            // 2. Load Telemetry (This is the heavy part)
            const telemetryResponse = await fetch(`/api/telemetry/${year}/${round}/R`);
            const tData = await telemetryResponse.json();

            if (tData.error) throw new Error(tData.error);

            telemetryData = tData;

            // Initialize Playback
            initializePlayback();

        } catch (error) {
            console.error('Error loading session:', error);
            alert('Failed to load session data. See console for details.');
        } finally {
            showLoading(false);
        }
    }

    function setupDrivers(drivers) {
        leaderboardList.innerHTML = '';
        driverColors = {};

        drivers.forEach((driver, index) => {
            driverColors[driver.abbreviation] = driver.color;

            const row = document.createElement('div');
            row.className = 'driver-row';
            row.dataset.driver = driver.abbreviation;
            row.innerHTML = `
                <div class="pos">${index + 1}</div>
                <div class="team-color" style="background: ${driver.color}"></div>
                <div class="driver-name">${driver.abbreviation}</div>
                <div class="driver-team">${driver.team}</div>
            `;

            row.addEventListener('click', () => selectDriver(driver.abbreviation));
            leaderboardList.appendChild(row);

            if (index === 0) selectDriver(driver.abbreviation);
        });
    }

    function selectDriver(driverId) {
        selectedDriver = driverId;

        // Update UI selection
        document.querySelectorAll('.driver-row').forEach(row => {
            row.classList.remove('active');
            if (row.dataset.driver === driverId) row.classList.add('active');
        });

        document.getElementById('telemetry-driver-name').textContent = driverId;

        // Update telemetry immediately
        if (telemetryData && telemetryData[driverId]) {
            updateTelemetryUI(telemetryData[driverId].data[currentTimeIndex]);
        }
    }

    function drawTrack(trackData) {
        const trace = {
            x: trackData.x,
            y: trackData.y,
            mode: 'lines',
            line: {
                color: '#ffffff',
                width: 4
            },
            hoverinfo: 'none'
        };

        const layout = {
            paper_bgcolor: 'rgba(0,0,0,0)',
            plot_bgcolor: 'rgba(0,0,0,0)',
            showlegend: false,
            margin: { t: 0, b: 0, l: 0, r: 0 },
            xaxis: { showgrid: false, zeroline: false, showticklabels: false },
            yaxis: { showgrid: false, zeroline: false, showticklabels: false, scaleanchor: "x", scaleratio: 1 }
        };

        Plotly.newPlot('track-plot', [trace], layout, { responsive: true, displayModeBar: false });
    }

    function initializePlayback() {
        // Find max length of data
        let maxLen = 0;
        Object.values(telemetryData).forEach(d => {
            if (d.data.length > maxLen) maxLen = d.data.length;
        });

        slider.max = maxLen - 1;
        slider.value = 0;
        currentTimeIndex = 0;

        updateVisualization(0);
    }

    function togglePlayback() {
        if (isPlaying) {
            stopPlayback();
        } else {
            startPlayback();
        }
    }

    function startPlayback() {
        if (!telemetryData) return;

        isPlaying = true;
        playBtn.textContent = '⏸';

        playbackInterval = setInterval(() => {
            if (currentTimeIndex >= parseInt(slider.max)) {
                stopPlayback();
                return;
            }

            currentTimeIndex++;
            slider.value = currentTimeIndex;
            updateVisualization(currentTimeIndex);

        }, 200 / playbackSpeed); // Base 200ms interval divided by speed
    }

    function stopPlayback() {
        isPlaying = false;
        playBtn.textContent = '▶';
        clearInterval(playbackInterval);
    }

    function updateVisualization(index) {
        // Update Cars on Track
        const carTraces = [];

        // Base track trace (we need to keep it)
        // Note: Plotly.animate is better for this but full redraw is easier to implement quickly
        // For better performance we should use Plotly.react or animate

        // Actually, let's just update the car markers
        // We need to know the track trace index, which is 0

        const carX = [];
        const carY = [];
        const carColors = [];
        const carText = [];

        // Update Telemetry & Leaderboard
        const currentPositions = [];

        Object.entries(telemetryData).forEach(([driver, info]) => {
            const dataPoint = info.data[index];
            if (dataPoint && dataPoint.X && dataPoint.Y) {
                carX.push(dataPoint.X);
                carY.push(dataPoint.Y);
                carColors.push(info.color || '#ffffff');
                carText.push(driver);

                // Collect position data for leaderboard update
                // We calculate position dynamically based on LapNumber and Distance
                if (dataPoint.LapNumber !== undefined && dataPoint.Distance !== undefined) {
                    currentPositions.push({
                        driver: driver,
                        lap: dataPoint.LapNumber,
                        distance: dataPoint.Distance
                    });
                }

                // Update telemetry if this is the selected driver
                if (driver === selectedDriver) {
                    updateTelemetryUI(dataPoint);
                }
            }
        });

        // Update Leaderboard Order
        if (currentPositions.length > 0) {
            updateLeaderboard(currentPositions);
        }

        // Update the plot with new car positions
        // We add a scatter trace for cars if it doesn't exist, or update it

        const trackDiv = document.getElementById('track-plot');

        if (trackDiv.data.length === 1) {
            // Add cars trace
            Plotly.addTraces(trackDiv, {
                x: carX,
                y: carY,
                mode: 'markers+text',
                marker: {
                    color: carColors,
                    size: 12,
                    line: { color: 'white', width: 1 }
                },
                text: carText,
                textposition: 'top center',
                textfont: { color: 'white' },
                hoverinfo: 'text'
            });
        } else {
            // Update existing cars trace (index 1)
            Plotly.restyle(trackDiv, {
                x: [carX],
                y: [carY],
                'marker.color': [carColors],
                text: [carText]
            }, [1]);
        }

        // Update Time Display
        // Assuming 0.2s per step
        const totalSeconds = index * 0.2;
        const date = new Date(totalSeconds * 1000);
        document.getElementById('current-time').textContent = date.toISOString().substr(11, 8);
    }

    function updateLeaderboard(positions) {
        // Sort by LapNumber (desc), then Distance (desc)
        positions.sort((a, b) => {
            if (a.lap !== b.lap) return b.lap - a.lap;
            return b.distance - a.distance;
        });

        // Assign rank based on sorted order
        positions.forEach((p, index) => {
            p.position = index + 1;
        });

        const list = document.getElementById('leaderboard-list');
        const rows = Array.from(list.children);

        // Create a map of driver rows for easy access
        const rowMap = {};
        rows.forEach(row => {
            if (row.dataset.driver) {
                rowMap[row.dataset.driver] = row;
            }
        });

        // Simple reordering: just append them in the new order
        // appendChild moves the element if it's already in the DOM
        positions.forEach(p => {
            const row = rowMap[p.driver];
            if (row) {
                // Update position number text
                const posEl = row.querySelector('.pos');
                if (posEl) posEl.textContent = p.position;

                list.appendChild(row);
            }
        });
    }

    function updateTelemetryUI(data) {
        if (!data) return;

        document.getElementById('tel-speed').textContent = Math.round(data.Speed);
        document.getElementById('bar-speed').style.width = `${Math.min(data.Speed / 3.5, 100)}%`; // Max ~350

        document.getElementById('tel-throttle').textContent = Math.round(data.Throttle);
        document.getElementById('bar-throttle').style.width = `${data.Throttle}%`;

        document.getElementById('tel-brake').textContent = Math.round(data.Brake);
        document.getElementById('bar-brake').style.width = `${data.Brake}%`;

        document.getElementById('tel-gear').textContent = data.nGear;

        const drsEl = document.getElementById('tel-drs');
        if (data.DRS > 8) { // DRS is usually 0-14, >8 means open
            drsEl.textContent = 'OPEN';
            drsEl.className = 'status-on';
        } else {
            drsEl.textContent = 'OFF';
            drsEl.className = 'status-off';
        }
    }

    function showLoading(show) {
        if (show) loadingOverlay.classList.remove('hidden');
        else loadingOverlay.classList.add('hidden');
    }
});
