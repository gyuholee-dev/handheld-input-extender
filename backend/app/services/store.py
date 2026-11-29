# SPDX-License-Identifier: GPL-3.0-only
"""Profiles (one JSON file each) and settings on disk. Files are replaced in one step, so a power cut leaves the old one."""
from __future__ import annotations

import json
import logging
import os
import re
import secrets
import tempfile
from pathlib import Path

from pydantic import ValidationError

from app.config import Paths
from app.schemas import PASSTHROUGH_ID, Profile, ProfileBody, Settings, passthrough

log = logging.getLogger(__name__)


class StoreError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def write_json(path: Path, data: object, mode: int = 0o644) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=path.parent, prefix=".write-")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as file:
            json.dump(data, file, ensure_ascii=False, indent=2)
            file.flush()
            os.fsync(file.fileno())
        os.chmod(temporary, mode)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


class Store:
    def __init__(self, paths: Paths):
        self.paths = paths

    def _file(self, profile_id: str) -> Path:
        if not re.fullmatch(r"[a-z0-9-]{1,40}", profile_id):
            raise StoreError("unknown profile", 404)
        return self.paths.profiles / f"{profile_id}.json"

    def profiles(self) -> list[Profile]:
        """The built-in profile first, then the stored ones by name. A file that cannot be read is left out."""
        found: list[Profile] = []
        for path in self.paths.profiles.glob("*.json"):
            try:
                profile = Profile.model_validate_json(path.read_text(encoding="utf-8"))
            except (OSError, ValidationError) as error:
                log.warning("profile file %s is not readable: %s", path.name, error)
                continue
            if profile.id == path.stem and not profile.builtin:
                found.append(profile)
        return [passthrough(), *sorted(found, key=lambda profile: profile.name.casefold())]

    def profile(self, profile_id: str) -> Profile:
        if profile_id == PASSTHROUGH_ID:
            return passthrough()
        try:
            return Profile.model_validate_json(self._file(profile_id).read_text(encoding="utf-8"))
        except (OSError, ValidationError) as error:
            raise StoreError("unknown profile", 404) from error

    def exists(self, profile_id: str) -> bool:
        try:
            self.profile(profile_id)
            return True
        except StoreError:
            return False

    def create(self, body: ProfileBody) -> Profile:
        profile = Profile(id=f"p-{secrets.token_hex(6)}", **body.model_dump())
        write_json(self._file(profile.id), profile.model_dump())
        return profile

    def save(self, profile_id: str, body: ProfileBody) -> Profile:
        if profile_id == PASSTHROUGH_ID:
            raise StoreError("the built-in profile cannot be changed", 409)
        self.profile(profile_id)
        profile = Profile(id=profile_id, **body.model_dump())
        write_json(self._file(profile_id), profile.model_dump())
        return profile

    def delete(self, profile_id: str) -> None:
        if profile_id == PASSTHROUGH_ID:
            raise StoreError("the built-in profile cannot be deleted", 409)
        self.profile(profile_id)
        self._file(profile_id).unlink()
        settings = self.settings()
        if settings.default_profile == profile_id:
            settings.default_profile = PASSTHROUGH_ID
        settings.game_profiles = {game: used for game, used in settings.game_profiles.items() if used != profile_id}
        self.save_settings(settings)

    def settings(self) -> Settings:
        try:
            return Settings.model_validate_json(self.paths.settings_file.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return Settings()
        except (OSError, ValidationError) as error:
            log.warning("settings are not readable, defaults are used: %s", error)
            return Settings()

    def save_settings(self, settings: Settings) -> None:
        write_json(self.paths.settings_file, settings.model_dump())
