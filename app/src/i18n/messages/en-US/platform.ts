const platform = {
  reminderNative:
    'Native app notifications (AlarmManager / UNUserNotificationCenter)',
  reminderBrowser: 'Browser notifications (page must stay open)',
  reminderUnavailable:
    'Native reminders unavailable: this build does not include the listdungeon-notify plugin',
  reminderUnsupported: 'Local notifications are not supported here',
  reminderNotBuilt:
    'The native reminder plugin is not compiled into this build. Rebuild a custom debug base in HBuilderX and run again.',
  reminderTestOk: 'Local reminder test succeeded',
  reminderCreateFailed:
    'Could not create the reminder. Make sure notifications are allowed and rebuild a custom base with the native plugin.',
  reminderNoPermission:
    'The reminder was scheduled, but notification permission is off. Enable it and try again.',
  reminderExactDelayed:
    'Reminder set for 3 seconds from now. Exact alarm permission is off, so it may be delayed by a few minutes.',
  reminderScheduled:
    'Reminder set for 3 seconds from now (works in the background; you should receive it within 3 seconds)',
  reminderMissingPlugin:
    'This build has no native reminder plugin, so reminders will not fire. Rebuild a custom debug base.',
  reminderBrowserDenied: 'Browser notification permission is not enabled',
  reminderBrowserScheduled:
    'Reminder set for 3 seconds from now (the page must stay open)',
  backupReadFailed: 'Could not read the file',
  backupNoPicker: 'Could not open the system file picker',
  backupUnsupported: 'This environment does not support choosing files',
  backupPlatformUnsupported:
    'This platform does not support choosing files yet. Please update the app and try again.',
  backupSaved: 'File saved to the location you chose',
  backupBrowserDownload: 'Browser download',
  backupSaveUnsupported: 'This environment does not support saving files',
  backupAppPath: 'App file: {path}',
  backupSaveFailed: 'Could not save the file: {error}',
  dbUnavailable:
    'This platform has no local database. Run the app on App or H5.',
  sqliteUnavailable:
    'PLUS_SQLITE_UNAVAILABLE: This build does not include the SQLite module. Enable SQLite in manifest and use a custom base or cloud build.',
  confirmTitle: 'Confirm',
};

export default platform;
