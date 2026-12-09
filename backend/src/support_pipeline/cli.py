import argparse
import json
import httpx


def main():
    parser = argparse.ArgumentParser(description="Import labelled JSONPlaceholder demo tickets")
    parser.add_argument("--api", default="http://localhost:8173")
    args = parser.parse_args()
    response = httpx.post(args.api + "/api/v1/imports/demo", json={"limit": 5}, timeout=15)
    response.raise_for_status()
    print(json.dumps(response.json(), indent=2))
