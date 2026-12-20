#!/bin/bash
# Stop the background bulb web app and remove it from login items.
LABEL="com.bulbcontrol.server"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null && echo "Stopped." || echo "Was not running."
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist" && echo "Removed autostart."
