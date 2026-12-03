const platform = {
  reminderNative: 'App 原生通知（AlarmManager / UNUserNotificationCenter）',
  reminderBrowser: '浏览器通知（需页面保持打开）',
  reminderUnavailable: '原生提醒不可用：当前基座未打包 listdungeon-notify 插件',
  reminderUnsupported: '当前环境不支持本地通知',
  reminderNotBuilt:
    '原生提醒插件没有编进当前基座：请在 HBuilderX 重新「制作自定义调试基座」后再运行',
  reminderTestOk: '本地提醒测试成功',
  reminderCreateFailed:
    '创建提醒失败：确认已允许通知权限，并重新制作包含原生插件的自定义基座',
  reminderNoPermission:
    '提醒已排入系统，但通知权限未开启：请打开通知权限后再试一次',
  reminderExactDelayed:
    '已安排 3 秒后提醒；未开启「闹钟和提醒」权限，到点可能延迟几分钟',
  reminderScheduled: '已安排 3 秒后提醒（可退到后台，3 秒内应收到）',
  reminderMissingPlugin:
    '当前基座没有原生提醒插件，提醒不会触发：请重新制作自定义调试基座',
  reminderBrowserDenied: '浏览器通知权限未开启',
  reminderBrowserScheduled: '已安排 3 秒后提醒（页面需保持打开）',
  backupReadFailed: '文件读取失败',
  backupNoPicker: '无法打开系统文件选择器',
  backupUnsupported: '当前环境不支持选择文件',
  backupPlatformUnsupported: '当前平台暂不支持选择文件，请更新版本后重试',
  backupSaved: '文件已保存到你选择的位置',
  backupBrowserDownload: '浏览器下载',
  backupSaveUnsupported: '当前环境不支持文件保存',
  backupAppPath: 'App 文件：{path}',
  backupSaveFailed: '文件保存失败：{error}',
  dbUnavailable: '当前平台未接入本地数据库，请使用 App 或 H5 运行',
  sqliteUnavailable:
    'PLUS_SQLITE_UNAVAILABLE: 当前基座未打包 SQLite 模块。请在 manifest 中启用 SQLite，并使用自定义基座或云打包。',
  confirmTitle: '确定',
};

export default platform;
