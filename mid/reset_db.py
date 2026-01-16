import sqlite3

db = sqlite3.connect("app.db")
cursor = db.cursor()

cursor.execute("DELETE FROM chats")
cursor.execute("DELETE FROM messages")

db.commit()

print("All chats and messages deleted!")
