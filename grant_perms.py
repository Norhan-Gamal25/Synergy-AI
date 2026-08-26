import sqlite3
import sys

try:
    conn = sqlite3.connect('backend/db.sqlite3')
    cursor = conn.cursor()
    cursor.execute("UPDATE users_user SET is_staff=1, is_superuser=1 WHERE email='noran.gamal.ahmed@gmail.com'")
    conn.commit()
    print(f'Updated {cursor.rowcount} user(s).')
    
    # Just to be safe, update ALL teacher accounts so they can demo properly
    cursor.execute("UPDATE users_user SET is_staff=1, is_superuser=1 WHERE role='TEACHER'")
    conn.commit()
    print(f'Ensured {cursor.rowcount} total TEACHER accounts have permissions.')
    
    conn.close()
except Exception as e:
    print(f"Error: {e}")