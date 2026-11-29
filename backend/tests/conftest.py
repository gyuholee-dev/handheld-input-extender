# SPDX-License-Identifier: GPL-3.0-only
import pytest

from app import config


@pytest.fixture
def paths(tmp_path):
    return config.Paths(data=tmp_path / "data", runtime=tmp_path / "run", devices=config.REPOSITORY_ROOT / "devices")


class Recorder:
    """An effect that remembers what it was asked to apply."""

    def __init__(self):
        self.applied = []
        self.well = True

    def apply(self, profile, settings):
        self.applied.append(profile.id)

    def healthy(self):
        return self.well
