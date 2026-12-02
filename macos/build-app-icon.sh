#!/bin/sh
set -eu

source_image="$SRCROOT/../packages/martian_ui/public/favicon.png"
iconset="$DERIVED_FILE_DIR/AppIcon.iconset"
destination="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/AppIcon.icns"

mkdir -p "$iconset" "$(dirname "$destination")"
for entry in 16x16:16 16x16@2x:32 32x32:32 32x32@2x:64 128x128:128 128x128@2x:256 256x256:256 256x256@2x:512 512x512:512 512x512@2x:1024; do
    name=${entry%:*}
    size=${entry#*:}
    sips -z "$size" "$size" "$source_image" --out "$iconset/icon_${name}.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$destination"
