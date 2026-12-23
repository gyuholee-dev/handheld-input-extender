# SPDX-License-Identifier: GPL-3.0-only
import pytest

from app import config


@pytest.fixture
def paths(tmp_path):
    return config.Paths(data=tmp_path / "data", runtime=tmp_path / "run", devices=config.REPOSITORY_ROOT / "devices")


def add_plugin(controller):
    """As on the device: the plugin reads the state and is loaded in Steam. Without it game mode does nothing."""
    controller.plugin_streams, controller.plugin_ui = 1, True
    return controller


class Recorder:
    """An effect that remembers what it was asked to apply."""

    def __init__(self):
        self.applied = []
        self.well = True

    def apply(self, profile, settings):
        self.applied.append(profile.id)

    def healthy(self):
        return self.well
