from .cli import app

if __name__ == "__main__":
    from .proclife import bind_children_to_me
    bind_children_to_me()  # Windows: FFmpeg children end when the engine ends
    app()
