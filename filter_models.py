import urllib.request
import json

req = urllib.request.Request("https://openrouter.ai/api/v1/models")
req.add_header("User-Agent", "EDA-Platform/1.0")
with urllib.request.urlopen(req) as res:
    data = json.loads(res.read().decode()).get("data", [])
    print("=== Free High-Performance Models on OpenRouter ===")
    for m in data:
        mid = m.get("id", "")
        pricing = m.get("pricing", {})
        prompt_cost = float(pricing.get("prompt", 0) or 0)
        completion_cost = float(pricing.get("completion", 0) or 0)
        
        if (prompt_cost == 0.0 and completion_cost == 0.0) or ":free" in mid:
            print(f"ID: {mid}")
            print(f"  Name: {m.get('name')}")
            print(f"  Context Window: {m.get('context_length')}")
            print(f"  Prompt Cost: ${prompt_cost}/M, Completion Cost: ${completion_cost}/M")
            print()
