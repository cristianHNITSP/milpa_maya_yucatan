import requests

def test_login():
    # Simulamos lo que hace el frontend
    session = requests.Session()
    resp = session.post("https://simdes-mx-cicy.duckdns.org/api/auth/login", json={"email":"admin@milpa.mx", "password":"admin123"})
    print("Login:", resp.status_code)
    print("Cookies recibidas:", session.cookies.get_dict())
    
    # Intentamos logout
    csrf = session.cookies.get("csrf_access_token")
    resp_logout = session.post("https://simdes-mx-cicy.duckdns.org/api/auth/logout", headers={"X-CSRF-TOKEN": csrf})
    print("Logout:", resp_logout.status_code)

test_login()
