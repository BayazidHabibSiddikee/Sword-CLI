import os
import json

settings_path = os.path.join(os.path.dirname(__file__), 'labgen', 'settings.json')
with open(settings_path, 'r') as f:
    data = json.load(f)

data['llm']['base_url'] = 'https://router.bynara.id/v1'

with open(settings_path, 'w') as f:
    json.dump(data, f, indent=2)
