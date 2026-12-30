import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'path'
import { pinyinInitial, FALLBACK } from './pinyinInitial.js'
import { resolveDownloadGroupMode, resolveDownloadGroupDir } from './downloadPath.js'

test('英文大小写取首字母', () => {
  assert.equal(pinyinInitial('Beyond - 光辉岁月'), 'B')
  assert.equal(pinyinInitial('beyond'), 'B')
  assert.equal(pinyinInitial('z'), 'Z')
})

test('中文按拼音首字母（大写）', () => {
  assert.equal(pinyinInitial('周杰伦'), 'Z')
  assert.equal(pinyinInitial('陈奕迅'), 'C')
  assert.equal(pinyinInitial('林俊杰'), 'L')
  assert.equal(pinyinInitial('王菲'), 'W')
  assert.equal(pinyinInitial('张学友'), 'Z')
  assert.equal(pinyinInitial('阿尔法'), 'A')
  assert.equal(pinyinInitial('群星 (Various Artists)'), 'Q')
})

// 实测核对：常见歌手 + 飞牛OS107 曲库实际歌手，覆盖 A-Z / other 各字母
const SINGER_CASES = {
  A: ['阿杜', '阿桑', '艾薇儿', '安室奈美惠', '爱戴'],
  B: ['八三夭', '白冰', '毕夏', '包美圣', 'Beyond', 'BIGBANG (빅뱅)'],
  C: ['蔡依林', '陈奕迅', '陈慧琳', '陈绮贞', '蔡健雅', '曹格', '陈小春', '岑宁儿', '陈粒', '崔健', '曾轶可', 'Cc7oo'],
  D: ['邓紫棋', '刀郎', '戴佩妮', '杜德伟', '动力火车', '大张伟', '丁当', '迪丽热巴', '丁程鑫'],
  E: ['恩雅'],
  F: ['范玮琪', '费玉清', '冯提莫', '方大同', '飞儿乐团', '凤凰传奇', '符龙飞'],
  G: ['郭富城', '高晓松', '龚琳娜', '光良', '古巨基', '关淑怡'],
  H: ['华晨宇', '黄家驹', '黄绮珊', '胡夏', '韩红', '后弦', '霍尊'],
  J: ['金志文', '姜育恒', '简弘亦', '吉杰', '江美琪', '嘉慧', '街道办GDC / 欧阳耀莹'],
  K: ['柯以敏', '柯有伦', '康姆士', '康晋荣'],
  L: ['林俊杰', '刘德华', '李荣浩', '梁静茹', '李健', '罗大佑', '黎明', '老狼', '鹿晗', '郎朗', '澜雨临汀'],
  M: ['毛不易', '莫文蔚', '麦浚龙', '满江', '孟庭苇', '梅艳芳'],
  N: ['那英', '南征北战', '宁静'],
  O: ['欧豪', '欧阳娜娜'],
  P: ['潘玮柏', '彭羚', '平安', '庞龙'],
  Q: ['齐秦', '齐豫', '曲肖冰', '乔欣', '钱雷', '邱泽', '祁紫檀', '群星 (Various Artists)'],
  R: ['任贤齐', '容祖儿', '阮经天'],
  S: ['孙燕姿', '苏打绿', '孙楠', '尚雯婕', '沈南', '石凯'],
  T: ['陶喆', '谭咏麟', '田馥甄', '唐汉霄'],
  W: ['王菲', '王力宏', '吴建豪', '魏晨', '韦礼安', '汪苏泷', '万妮达Vinida Weng'],
  X: ['薛之谦', '许嵩', '萧敬腾', '徐良', '小沈阳', '希林娜依高'],
  Y: ['杨千嬅', '易烊千玺', '羽泉', '于文文', '郁可唯', '叶倩文'],
  Z: ['周杰伦', '张学友', '张惠妹', '赵雷', '周深', '张杰', '卓文萱', '朱桦', '张茜（张惜淇）', '周太初'],
  other: ['1K', '2NE1 (투애니 원)', '7zA / Komi酱', '7zA, Komi酱', '123 起步'],
}

test('常见歌手拼音首字母核对（ICU 主路径）', () => {
  let total = 0
  for (const [want, names] of Object.entries(SINGER_CASES)) {
    for (const n of names) {
      assert.equal(pinyinInitial(n), want, `${n} 应归入 ${want}`)
      total++
    }
  }
  assert.ok(total >= 140, `覆盖数量不足: ${total}`)
})

test('裁剪版 ICU 兜底字表覆盖常见歌手首字', () => {
  for (const [want, names] of Object.entries(SINGER_CASES)) {
    for (const n of names) {
      const chars = Array.from(n)
      const ch = chars.find((c) => c.trim() && !/[\s\p{P}\p{S}]/u.test(c)) || chars[0]
      if (!/[\u3400-\u9fff\uf900-\ufaff]/.test(ch)) continue
      assert.equal(FALLBACK.get(ch), want, `「${ch}」兜底应归入 ${want}`)
    }
  }
})

test('数字、符号、空值归 other，跳过前置标点', () => {
  assert.equal(pinyinInitial('123abc'), 'other')
  assert.equal(pinyinInitial('《爱的代价》'), 'A')
  assert.equal(pinyinInitial(''), 'other')
  assert.equal(pinyinInitial('…'), 'other')
})

test('pinyin 模式被识别', () => {
  assert.equal(resolveDownloadGroupMode({ 'download.savePathGroupBy': 'pinyin' }), 'pinyin')
})

test('拼音归类按 歌手首字母 / 歌手 / 专辑 落盘（首字母取歌手，不跟歌名或模板）', () => {
  const root = path.resolve('/download')
  const settings = { 'download.savePathGroupBy': 'pinyin', 'download.fileName': '{name} - {singer}' }

  assert.equal(
    resolveDownloadGroupDir(root, settings, { name: '七里香', singer: '周杰伦', album: '七里香' }),
    path.join(root, 'Z', '周杰伦', '七里香'),
  )
  assert.equal(
    resolveDownloadGroupDir(root, settings, { name: '富士山下', singer: '陈奕迅', album: '富士山下' }),
    path.join(root, 'C', '陈奕迅', '富士山下'),
  )
  // 歌名与歌手首字母不同时，仍按歌手
  assert.equal(
    resolveDownloadGroupDir(root, settings, { name: '爱在西元前', singer: '周杰伦', album: '范特西' }),
    path.join(root, 'Z', '周杰伦', '范特西'),
  )
})

test('拼音归类：多歌手进群星(Q)，无歌手归 other，未知专辑不建专辑层', () => {
  const root = path.resolve('/download')
  const settings = { 'download.savePathGroupBy': 'pinyin', 'download.fileName': '{name} - {singer}' }
  assert.equal(
    resolveDownloadGroupDir(root, settings, { name: '稻香', singer: '周杰伦 / 林俊杰', album: '未知专辑' }),
    path.join(root, 'Q', '群星'),
  )
  assert.equal(
    resolveDownloadGroupDir(root, settings, { name: '123 起步', singer: '', album: '起步专辑' }),
    path.join(root, 'other', '起步专辑'),
  )
})

test('拼音归类保留歌单文件夹前缀，且不会套娃', () => {
  const root = path.resolve('/download')
  const settings = { 'download.savePathGroupBy': 'pinyin', 'download.fileName': '{name} - {singer}' }
  assert.equal(
    resolveDownloadGroupDir(root, settings, { name: '七里香', singer: '周杰伦', album: '七里香', listName: '我的歌单' }),
    path.join(root, '我的歌单', 'Z', '周杰伦', '七里香'),
  )
  assert.equal(
    resolveDownloadGroupDir(path.join(root, 'Z', '周杰伦'), settings, { name: '七里香', singer: '周杰伦', album: '七里香' }),
    path.join(root, 'Z', '周杰伦', '七里香'),
  )
})

test('老的分组方式不受影响', () => {
  const root = path.resolve('/download')
  const task = { name: '七里香', singer: '周杰伦', album: '七里香' }
  assert.equal(resolveDownloadGroupDir(root, { 'download.savePathGroupBy': 'artist' }, task), path.join(root, '周杰伦'))
  assert.equal(resolveDownloadGroupDir(root, { 'download.savePathGroupBy': 'album' }, task), path.join(root, '七里香'))
  assert.equal(resolveDownloadGroupDir(root, { 'download.savePathGroupBy': 'none' }, task), root)
})

test('多歌手归属：默认/群星进 Various，primary 取第一位歌手（与文件管理整理一致）', () => {
  const root = path.resolve('/download')
  const duet = { name: '稻香', singer: '周杰伦 / 林俊杰', album: '范特西' }
  const variousDir = path.join(root, '群星 (Various Artists)')
  const primaryDir = path.join(root, '周杰伦', '范特西')
  // 按歌手：默认 various
  assert.equal(resolveDownloadGroupDir(root, { 'download.savePathGroupBy': 'artist' }, duet), variousDir)
  assert.equal(resolveDownloadGroupDir(root, { 'download.savePathGroupBy': 'artist', 'download.artistGroupMode': 'various' }, duet), variousDir)
  assert.equal(resolveDownloadGroupDir(root, { 'download.savePathGroupBy': 'artist', 'download.artistGroupMode': 'primary' }, duet), path.join(root, '周杰伦'))
  // 按歌手/专辑：primary 取第一位歌手进其专辑目录
  assert.equal(resolveDownloadGroupDir(root, { 'download.savePathGroupBy': 'artist-album', 'download.artistGroupMode': 'various' }, duet), path.join(variousDir, '范特西'))
  assert.equal(resolveDownloadGroupDir(root, { 'download.savePathGroupBy': 'artist-album', 'download.artistGroupMode': 'primary' }, duet), primaryDir)
  // 拼音归类：default 群星(Q)，primary 取第一位(Z/周杰伦)
  assert.equal(resolveDownloadGroupDir(root, { 'download.savePathGroupBy': 'pinyin' }, duet), path.join(root, 'Q', '群星', '范特西'))
  assert.equal(resolveDownloadGroupDir(root, { 'download.savePathGroupBy': 'pinyin', 'download.artistGroupMode': 'primary' }, duet), path.join(root, 'Z', '周杰伦', '范特西'))
  // 单歌手两种模式一致
  const solo = { name: '七里香', singer: '周杰伦', album: '七里香' }
  assert.equal(resolveDownloadGroupDir(root, { 'download.savePathGroupBy': 'artist', 'download.artistGroupMode': 'primary' }, solo), path.join(root, '周杰伦'))
})
