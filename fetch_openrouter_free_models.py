import urllib.request
import json

req = urllib.request.Request("https://openrouter.ai/api/v1/models")
req.add_header("User-Agent", "EDA-Platform/1.0")
try:
    with urllib.request.urlopen(req) as response:
        data = json.loads(response.read().decode())
        models = data.get("data", [])
        free_models = []
        for m in models:
            pricing = m.get("pricing", {})
            p = float(pricing.get("prompt", "0") or "0")
            c = float(pricing.get("completion", "0") or "0")
            if p == 0.0 and c == 0.0:
                free_models.append(m)
        print(f"Total models available: {len(models)}")
        print(f"Total 100% FREE models: {len(free_models)}\n")
        print("=== Top Free Models on OpenRouter ===")
        for fm in free_models:
            print(f"- ID: {fm['id']} | Name: {fm.get('name')} | Context: {fm.get('context_length')}")
except Exception as e:
    print("Error:", e)
