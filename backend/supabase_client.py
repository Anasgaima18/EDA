import os
from typing import Optional, Dict, Any
from supabase import create_client, Client

class SupabaseCloudClient:
    def __init__(self):
        self.url = os.environ.get("SUPABASE_URL", "")
        self.key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", os.environ.get("SUPABASE_ANON_KEY", ""))
        self.client: Optional[Client] = None
        if self.url and self.key:
            try:
                self.client = create_client(self.url, self.key)
            except Exception as e:
                print(f"[Supabase Warning] Could not initialize cloud client: {e}")

    def is_configured(self) -> bool:
        return self.client is not None

    def upload_artifact_blob(self, bucket_name: str, storage_path: str, local_filepath: str) -> Optional[str]:
        if not self.client or not os.path.exists(local_filepath):
            return None
        try:
            with open(local_filepath, "rb") as f:
                res = self.client.storage.from_(bucket_name).upload(storage_path, f)
            return storage_path
        except Exception as e:
            print(f"[Supabase Storage Error] {e}")
            return None
