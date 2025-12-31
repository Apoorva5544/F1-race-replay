import fastf1
import fastf1.plotting
import pandas as pd
import numpy as np
import os
import logging

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

class F1DataManager:
    def __init__(self, cache_dir='cache'):
        self.cache_dir = cache_dir
        self._setup_cache()
        
    def _setup_cache(self):
        """Enable FastF1 cache."""
        if not os.path.exists(self.cache_dir):
            os.makedirs(self.cache_dir)
        fastf1.Cache.enable_cache(self.cache_dir)
        logger.info(f"FastF1 cache enabled at {self.cache_dir}")

    def get_session(self, year, grand_prix, session_type='R'):
        """Load a specific race session."""
        try:
            session = fastf1.get_session(year, grand_prix, session_type)
            session.load()
            logger.info(f"Loaded session: {year} {grand_prix} {session_type}")
            return session
        except Exception as e:
            logger.error(f"Failed to load session: {e}")
            raise

    def get_circuit_info(self, session):
        """Extract circuit information and track map data."""
        circuit_info = session.get_circuit_info()
        
        # Get a lap to extract telemetry for the track map
        # We use the fastest lap of the session to get a good representation of the racing line
        fastest_lap = session.laps.pick_fastest()
        telemetry = fastest_lap.get_telemetry()
        
        track_data = {
            'name': session.event.EventName,
            'location': session.event.Location,
            'x': telemetry['X'].tolist(),
            'y': telemetry['Y'].tolist(),
            'corners': [] # FastF1 circuit_info might have corner data, but we'll stick to basic shape first
        }
        
        # If circuit_info has corners (newer FastF1 versions), we could add them
        if hasattr(circuit_info, 'corners'):
             track_data['corners'] = circuit_info.corners.to_dict('records')

        return track_data

    def get_driver_telemetry(self, session, driver_id):
        """Get telemetry for a specific driver for the whole session or specific laps."""
        # This can be heavy, so we might want to optimize or paginate
        laps = session.laps.pick_driver(driver_id)
        if laps.empty:
            return None
            
        # For replay, we might want position data for all drivers synchronized
        # This is complex because laps are different lengths. 
        # We'll need a way to sync by session time.
        return laps

    def get_all_drivers_positions(self, session):
        """
        Get position data for all drivers interpolated to a common time index.
        This is crucial for the replay visualization.
        """
        logger.info("Processing driver positions...")
        
        # Create a list of all drivers
        drivers = session.drivers
        
        # We need a common time index. 
        # We can use the session time from the start of the race to the end.
        # Let's find the global start and end time of the race laps.
        # Note: session.laps contains all laps.
        
        # Filter for valid laps to avoid outliers
        valid_laps = session.laps.pick_quicklaps()
        
        if valid_laps.empty:
             # Fallback if pick_quicklaps returns nothing (e.g. wet race or issues)
             valid_laps = session.laps
        
        # To make this efficient for the frontend, we might want to downsample
        # FastF1 telemetry is usually high frequency.
        
        all_driver_data = {}
        
        for driver in drivers:
            try:
                # Get all laps for the driver
                driver_laps = session.laps.pick_driver(driver)
                if driver_laps.empty:
                    continue
                
                # Get telemetry for all laps. 
                # Ideally we want 'SessionTime', 'X', 'Y', 'Speed', 'Throttle', 'Brake', 'nGear', 'DRS'
                # merging telemetry for all laps can be slow.
                
                # We need to merge with lap data to get Position? 
                # Actually, get_telemetry() on laps usually doesn't include Position.
                # We might need to merge it manually or use a different approach.
                # For now, let's try to see if we can get it. 
                # If not, we might have to stick to static or lap-based.
                # But wait, we can just merge the lap 'Position' into the telemetry based on the lap number?
                
                telemetry = driver_laps.get_telemetry()
                
                # Merge Position from laps
                # driver_laps has 'LapNumber' and 'Position'
                # telemetry has 'LapNumber' (usually)
                
                if 'Position' not in telemetry.columns and 'LapNumber' in telemetry.columns:
                    # Create a mapping of LapNumber to Position
                    lap_pos_map = driver_laps[['LapNumber', 'Position']].set_index('LapNumber')['Position'].to_dict()
                    telemetry['Position'] = telemetry['LapNumber'].map(lap_pos_map)
                
                # Downsample to manageable size (e.g., 10Hz or 5Hz)
                # Original is often ~4-20Hz depending on source
                # Let's resample to 0.2s (5Hz)
                
                # We need to ensure 'SessionTime' is the index for resampling
                telemetry['SessionTime'] = pd.to_timedelta(telemetry['SessionTime'])
                telemetry = telemetry.set_index('SessionTime')
                
                # Select columns
                telemetry_cols = ['X', 'Y', 'Speed', 'Throttle', 'Brake', 'nGear', 'DRS']
                position_cols = ['LapNumber', 'Distance']
                
                # Ensure columns exist
                avail_tel_cols = [c for c in telemetry_cols if c in telemetry.columns]
                avail_pos_cols = [c for c in position_cols if c in telemetry.columns]
                
                # 1. Process Telemetry (Interpolate)
                tel_subset = telemetry[avail_tel_cols].copy()
                for col in avail_tel_cols:
                    tel_subset[col] = pd.to_numeric(tel_subset[col], errors='coerce')
                
                resampled_tel = tel_subset.resample('200ms').mean().interpolate()
                
                # 2. Process Position Data (Forward Fill to avoid interpolation artifacts on lap boundaries)
                pos_subset = telemetry[avail_pos_cols].copy()
                for col in avail_pos_cols:
                    pos_subset[col] = pd.to_numeric(pos_subset[col], errors='coerce')
                    
                resampled_pos = pos_subset.resample('200ms').ffill()
                
                # Combine
                resampled = pd.concat([resampled_tel, resampled_pos], axis=1)
                
                driver_data = resampled.reset_index()
                
                # Convert Timedelta to seconds for easier JS handling
                driver_data['SessionTime'] = driver_data['SessionTime'].dt.total_seconds()
                
                # Replace NaNs
                driver_data = driver_data.fillna(0)
                
                driver_info = session.get_driver(driver)
                team_color = driver_info['TeamColor']
                color = '#' + team_color if team_color else '#ffffff'
                
                all_driver_data[driver_info['Abbreviation']] = {
                    'color': color,
                    'team': driver_info['TeamName'],
                    'name': driver_info['Abbreviation'],
                    'data': driver_data.to_dict('records')
                }
                logger.info(f"Processed data for driver {driver}")
                
            except Exception as e:
                logger.warning(f"Could not process driver {driver}: {e}")
                continue
                
        return all_driver_data

    def get_race_list(self, year):
        """Get list of races for a year."""
        schedule = fastf1.get_event_schedule(year)
        # Filter for completed events or all events
        races = []
        for _, row in schedule.iterrows():
            races.append({
                'RoundNumber': row['RoundNumber'],
                'EventName': row['EventName'],
                'Location': row['Location'],
                'OfficialEventName': row['OfficialEventName'],
                'EventDate': row['EventDate'].isoformat() if pd.notnull(row['EventDate']) else None,
                'Session1Date': row['Session1Date'].isoformat() if pd.notnull(row['Session1Date']) else None,
                # Add other sessions as needed
            })
        return races
