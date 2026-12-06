"""Domain errors whose messages are shown to the user (pt-BR)."""


class UserFacingError(Exception):
    """An error whose message is safe and meant to be shown in the UI."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class MissingConfigError(UserFacingError):
    def __init__(self, var: str):
        super().__init__(f"Configure {var} no arquivo .env", 400)
