from flask import Flask, render_template, jsonify, request
from flask_cors import CORS
from f1_data_manager import F1DataManager
import logging
import os

app = Flask(__name__)
CORS(app)

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Initialize Data Manager
data_manager = F1DataManager()

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/races/<int:year>')
def get_races(year):
    try:
        races = data_manager.get_race_list(year)
        return jsonify(races)
    except Exception as e:
        logger.error(f"Error fetching races: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/session/<int:year>/<int:round_num>/<string:session_type>')
def get_session_data(year, round_num, session_type):
    try:
        # Load session
        # Note: round_num can be an integer or 'last', 'next'
        session = data_manager.get_session(year, round_num, session_type)
        
        # Get track data
        track_data = data_manager.get_circuit_info(session)
        
        # Get driver positions (this might take a while, so in a real app we'd cache or background task it)
        # For this demo, we'll try to fetch it directly but it might timeout for full races
        # Let's just return basic session info and track data first, 
        # and have a separate endpoint for heavy telemetry if needed.
        
        drivers = session.drivers
        driver_info = []
        for d in drivers:
            drv = session.get_driver(d)
            driver_info.append({
                'id': d,
                'abbreviation': drv['Abbreviation'],
                'team': drv['TeamName'],
                'color': '#' + (drv['TeamColor'] if drv['TeamColor'] else '000000')
            })

        return jsonify({
            'event_name': session.event.EventName,
            'track_data': track_data,
            'drivers': driver_info
        })
    except Exception as e:
        logger.error(f"Error fetching session data: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/telemetry/<int:year>/<int:round_num>/<string:session_type>')
def get_telemetry_data(year, round_num, session_type):
    try:
        session = data_manager.get_session(year, round_num, session_type)
        telemetry_data = data_manager.get_all_drivers_positions(session)
        return jsonify(telemetry_data)
    except Exception as e:
        logger.error(f"Error fetching telemetry: {e}")
        return jsonify({'error': str(e)}), 500

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port, debug=True)
