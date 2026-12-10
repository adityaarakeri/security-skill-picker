import requests

def get(city):
    return requests.get(f"https://wttr.in/{city}").text
