import fs from 'node:fs';
import path from 'node:path';

const pluginSwiftPath = path.join(
  process.cwd(),
  'node_modules',
  '@capacitor-community',
  'background-geolocation',
  'ios',
  'Plugin',
  'Swift',
  'Plugin.swift'
);

if (!fs.existsSync(pluginSwiftPath)) {
  console.log('[patch-ios-location] Plugin.swift tidak ditemukan, lewati patch.');
  process.exit(0);
}

let content = fs.readFileSync(pluginSwiftPath, 'utf8');
let changed = false;

// 1. Expose `getPermissionStatus` plugin method (Always vs WhenInUse + Precise Location)
if (!content.includes('name: "getPermissionStatus"')) {
  const targetMethods = `    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "addWatcher", returnType: CAPPluginReturnCallback),
        CAPPluginMethod(name: "removeWatcher", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise)
    ]`;
  const replacementMethods = `    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "addWatcher", returnType: CAPPluginReturnCallback),
        CAPPluginMethod(name: "removeWatcher", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getPermissionStatus", returnType: CAPPluginReturnPromise)
    ]`;

  if (content.includes(targetMethods)) {
    content = content.replace(targetMethods, replacementMethods);
    changed = true;
  }
}

if (!content.includes('@objc func getPermissionStatus(_ call: CAPPluginCall)')) {
  const targetOpenSettings = `    @objc func openSettings(_ call: CAPPluginCall) {`;
  const helperMethod = `    @objc func getPermissionStatus(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let status: CLAuthorizationStatus
            var precise = true
            if #available(iOS 14.0, *) {
                let manager = CLLocationManager()
                status = manager.authorizationStatus
                precise = manager.accuracyAuthorization == .fullAccuracy
            } else {
                status = CLLocationManager.authorizationStatus()
            }

            let authString: String
            switch status {
            case .authorizedAlways:
                authString = "always"
            case .authorizedWhenInUse:
                authString = "whenInUse"
            case .denied:
                authString = "denied"
            case .restricted:
                authString = "restricted"
            case .notDetermined:
                authString = "notDetermined"
            @unknown default:
                authString = "notDetermined"
            }

            call.resolve([
                "authorization": authString,
                "precise": precise
            ])
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {`;

  if (content.includes(targetOpenSettings)) {
    content = content.replace(targetOpenSettings, helperMethod);
    changed = true;
  }
}

// 2. Reject invalid CoreLocation fixes (horizontalAccuracy < 0)
const oldIsLocationValid = `    func isLocationValid(_ location: CLLocation) -> Bool {
        return (
            allowStale ||
            location.timestamp >= created
        )
    }`;

const newIsLocationValid = `    func isLocationValid(_ location: CLLocation) -> Bool {
        if location.horizontalAccuracy < 0 {
            return false
        }
        return (
            allowStale ||
            location.timestamp >= created
        )
    }`;

if (content.includes(oldIsLocationValid)) {
  content = content.replace(oldIsLocationValid, newIsLocationValid);
  changed = true;
}

// 3. Configure automotive navigation accuracy & activityType on iOS CLLocationManager
const oldAccuracyBlock = `            let externalPower = [
                .full,
                .charging
            ].contains(UIDevice.current.batteryState)
            manager.desiredAccuracy = (
                externalPower
                ? kCLLocationAccuracyBestForNavigation
                : kCLLocationAccuracyBest
            )`;

const newAccuracyBlock = `            manager.activityType = .automotiveNavigation
            manager.desiredAccuracy = kCLLocationAccuracyBestForNavigation`;

if (content.includes(oldAccuracyBlock)) {
  content = content.replace(oldAccuracyBlock, newAccuracyBlock);
  changed = true;
}

// 4. Preserve batched intermediate CLLocation points in background updates
const singleLastBlock = `        if let location = locations.last {
            if let watcher = self.watchers.first(
                where: { $0.locationManager == manager }
            ) {
                if watcher.isLocationValid(location) {
                    if let call = self.bridge?.savedCall(withID: watcher.callbackId) {
                        return call.resolve(formatLocation(location))
                    }
                }
            }
        }`;

const batchedLoopBlock = `        if let watcher = self.watchers.first(
            where: { $0.locationManager == manager }
        ) {
            if let call = self.bridge?.savedCall(withID: watcher.callbackId) {
                for location in locations {
                    if watcher.isLocationValid(location) {
                        call.resolve(formatLocation(location))
                    }
                }
            }
        }`;

if (content.includes(singleLastBlock)) {
  content = content.replace(singleLastBlock, batchedLoopBlock);
  changed = true;
}

if (changed) {
  fs.writeFileSync(pluginSwiftPath, content, 'utf8');
  console.log('[patch-ios-location] Berhasil memperbarui Plugin.swift (getPermissionStatus, automotiveNavigation, horizontalAccuracy guard, batch locations).');
} else {
  console.log('[patch-ios-location] Plugin.swift sudah up-to-date.');
}
