import urllib.request
import json
from datetime import datetime

req = urllib.request.Request("https://openrouter.ai/api/v1/models")
req.add_header("User-Agent", "EDA-Platform/1.0")
with urllib.request.urlopen(req) as res:
    data = json.loads(res.read().decode()).get("data", [])
    
    free_models = []
    for m in data:
        mid = m.get("id", "")
        pricing = m.get("pricing", {})
        prompt_cost = float(pricing.get("prompt", 0) or 0)
        completion_cost = float(pricing.get("completion", 0) or 0)
        
        if (prompt_cost == 0.0 and completion_cost == 0.0) or ":free" in mid:
            created_ts = m.get("created", 0)
            free_models.append({
                "id": mid,
                "name": m.get("name"),
                "created": created_ts,
                "created_str": datetime.utcfromtimestamp(created_ts).strftime('%Y-%m-%d %H:%M') if created_ts else "Unknown",
                "context": m.get("context_length"),
                "description": m.get("description", "")[:120]
            })

    # Sort descending by creation timestamp (latest first)
    free_models.sort(key=lambda x: x["created"], reverse=True)
    
    print(f"Total Free Models Found: {len(free_models)}\n")
    print("=== Free Models Sorted by Newest Release Date ===")
    for fm in free_models:
        print(f"Date: {fm['created_str']} | ID: {fm['id']}")
        print(f"  Name: {fm['name']}")
        print(f"  Context: {fm['context']}")
        print(f"  Desc: {fm['description']}")
        print()
