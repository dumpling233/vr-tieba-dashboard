import re

# Refined VirtuaReal complete roster (VRP Gen 1-29, VR Link, VR Star)
# Precision-audited across 5,693 threads and 105,909 posts/replies/sub-comments in vr信吧 (2026-11-29 ~ 2026-12-29).

def _word(w):
    return rf"(?<![a-zA-Z0-9]){re.escape(w)}(?![a-zA-Z0-9])"

VR_ROSTER = [
    # ==================== 29期 (2026.12) ====================
    {
        "id": "白石真", "en": "Makoto", "branch": "VRP", "gen": "29期", "status": "现役",
        "patterns": [
            (r"白石真|白石(?!麻衣)|齐白石|白素真|李石真|乐邦真士|吉他妹|吉他姐|真姐(?!妹)", "direct"),
            (r"(?<!老祖)(?<!弥弥)(?<![认清逼])真真(?!正正|切切|假假|实实|诚诚|的)", "direct"),
            (r"(?<!东)京爷(?!v我|顶级)|(?<!东)京✌", "direct"),
            (_word("makoto"), "direct"),
            (r"まこと", "direct"),
            (_word("bsz"), "direct"),
            (r"真的耶|真的野|真的爷|真的✌", "fan"),
        ],
    },
    {
        "id": "凛凛奈", "en": "Nana", "branch": "VRP", "gen": "29期", "status": "现役",
        "patterns": [
            (r"凛凛奈|凛奈|00奈|凛凛鲨", "direct"),
            (r"(?<![a-zA-Z0-9])(?:009|00nn|00nana(?:na)?|lln)(?![a-zA-Z0-9])", "direct"),
            # Bare "nana" collides with the anime NANA watched by Hazel in Dec 2026; match unambiguous member forms for now
            (r"nana酱|力挺nana|退了nana|同期的nana|nana(?:不知道|不打)", "direct"),
            (r"(?<!头像是)(?<!我的好)粉毛(?!恶魔|兔子|老鼠|偷电|呆呆兽|角色|她妈|绿毛|红毛|黄毛|橱窗)", "direct"),
            (r"(?<!变成)(?<!三个)(?<!277)(?<![用有是深浅淡粉红白黑])粉色(?!软件|平台|app|头发|发色|皮肤|衣服|裙子|胡子|方块|兔耳|哥特|pocky|小蛋糕|电竞|背景|头像|按钮|字|名字|瞳|眼|外套|裤子|鞋|的|系|丝|带|花|裙|帽|包|墙|床|手机|纸|屏|277)", "direct"),
            (r"小粉(?!螈|原|丝|红|嫩|色)", "direct"),
            (r"补叮熊|布丁熊", "fan"),
        ],
    },
    {
        "id": "灯久", "en": "Tokyu", "branch": "VRP", "gen": "29期", "status": "现役",
        "patterns": [
            (r"灯久|灯九|灯皇|老灯|丁真久|东京灯", "direct"),
            (r"(?<!新来的)小灯(?!牌|泡|笼|箱|柱|串|饰|丝|光)", "direct"),
            (r"羊姐(?!烂梗)", "direct"),
            (r"小羊(?!皮肤|肉|羔|驼|排|腿|群|奶|毛|角)", "direct"),
            (_word("tokyu"), "direct"),
            # 粉丝团名暂为默认「粉丝团」，待官宣定名后补充 fan 规则
        ],
    },
    {
        "id": "池野原", "en": "Hara", "branch": "VRP", "gen": "29期", "status": "现役",
        "patterns": [
            (r"池野原|池原野|池野源|池野|野原|蓝忍|东北雨姐", "direct"),
            (r"(?<!香)蓝毛", "direct"),
            (r"小蓝(?!鸟|书|鲸|车|瓶)", "direct"),
            (r"(?<!爽摸)(?<!爽摸完)(?<!白色绿色)(?<!细节)(?<![深浅淡天海蔚靛墨宝湖灰粉紫红绿黄黑白])蓝色(?!妈妈|女人|蝴蝶|🦋|头发|发色|皮肤|衣服|裙子|袜|背景|头像|按钮|字体|字|瞳|眼|渐变|的|块|线|点|光|海|天|火|血|雨|伞|围巾|外套|裤子|鞋|猫|狗|框|标|灯|卡|牌|星原|妖姬|药丸|生死恋|多瑙河|绿色|yzm)", "direct"),
            (_word("hara"), "direct"),
            (_word("cyy"), "direct"),
            (r"小原朵|原朵", "fan"),
        ],
    },

    # ==================== 28期 (2026.08) ====================
    {
        "id": "小松绿", "en": "Viridis", "branch": "VRP", "gen": "28期", "status": "现役",
        "patterns": [
            (r"小松绿|松绿|绿神|绿绿|绿区|小孙女|绿考子|绿孝子|绿弟", "direct"),
            (r"(?<!小)小绿(?!书|豆|茶|植|帽|帽子|人|瓶|伞|箭|泥)", "direct"),
            (r"绿色(?!地狱|大蛋|环保|健康|通道|背景|头发|发色|皮肤|衣服|裙子|瞳|眼|按钮|图标|头像|头像框|字|标|灯|块|线|条|的|死库水|羽绒服|外套|短袖|衬衫|裤子|鞋)", "direct"),
            (_word("xsl"), "direct"),
            (_word("viridis"), "direct"),
            (_word("cydl"), "direct"),
            (r"叶绿素|葉绿素|枼绿素", "fan"),
            (_word("yls"), "fan"),
        ],
    },
    {
        "id": "枝堇", "en": "Sumire", "branch": "VRP", "gen": "28期", "status": "现役",
        "patterns": [
            (r"枝堇|枝堇宝|枝大姐|大堇|小枝|小堇|堇姐|堇神|紫神|紫区|纸巾|🧻|🐗|堇考子|堇孝子|堇8|堇吧", "direct"),
            (r"紫色(?!小猪|系小猪|猪|🐗|字|头发|发色|皮肤|衣服|裙子|瞳|眼|背景|头像|按钮|品质|装备|卡片|的)", "direct"),
            (_word("sumire"), "direct"),
            (r"小粉螈|小粉原", "fan"),
            (_word("xfy"), "fan"),
        ],
    },
    {
        "id": "灯羽啾", "en": "Chu2u", "branch": "VRP", "gen": "28期", "status": "现役",
        "patterns": [
            (r"灯羽啾|羽啾啾|羽啾|宇宙楚平方|楚平方|啾啾|啾宝|小啾|大白区|白区|啾考子", "direct"),
            (r"白色(?!相簿|相薄|头发|发色|皮肤|衣服|裙子|袜子|丝袜|死库水|羽绒服|短袖|衬衫|裤子|外套|毛衣|连衣裙|长裙|短裙|领带|蝴蝶结|鞋|手套|帽子|口罩|花|光|雾|云|雪|墙|床|桌|车|盒子|袋子|手机|背景|字体|字|球|猫|狗|的|纸|板|屏)", "direct"),
            (_word("chu2u"), "direct"),
            (_word("chuchu"), "direct"),
            (r"宇宙猫", "fan"),
            (_word("yzm"), "fan"),
        ],
    },
    {
        "id": "四时小路", "en": "Yotsuji Komichi", "branch": "VRP", "gen": "28期", "status": "暂停活动",
        "patterns": [
            (r"四时小路|四小时路|路神|路姐|路考子|路孝子|黑考子", "direct"),
            (r"(?<![一条走抄大小])小路(?!上|边|口|径|子|线|车|人|灯)", "direct"),
            (r"黑色(?!音符|幽默|衣服|头发|发色|丝袜|背景|字体|头像|卡片|外套|裙子|裤子|鞋|猫|狗|长发|短发|大衣|羽绒服|毛衣|手套|帽子|的|死库水|长袜|短袜|瞳|眼|框|字|线|块|点)", "direct"),
            (_word("4016"), "direct"),
            (_word("komichi"), "direct"),
            (_word("yotsuji"), "direct"),
            (r"小路泥|小绿泥", "fan"),
            (_word("xln"), "fan"),
        ],
    },

    # ==================== 27期 (2026.01) ====================
    {
        "id": "灰泽满", "en": "Hazel", "branch": "VRP", "gen": "27期", "status": "现役",
        "patterns": [
            (r"灰泽满|泽满|小满|满神|满圣|满姐|满弟|满宝|满区|灰老先生|满考子|满孝子|满爸|满妈|钻姐|小灰灰", "direct"),
            (r"(?<!自称是)(?<!自称)(?<!小)灰灰(?!的)", "direct"),
            (r"(?<![深浅淡银黑白红蓝绿黄紫粉])灰色(?!头发|发色|皮肤|衣服|裙子|背景|头像|按钮|的|瞳|眼|外套|裤子|鞋|猫|狗|字|框|线|块|点|调|地带|产业|收入|空间|驼背|蟑螂)", "direct"),
            (r"(?<![货意气心获点恶信力福绪忆量情诚干元收槽自活幸回能爱])满满(?!当当|的|地|一|都是|全是)", "direct"),
            (_word("hzm"), "direct"),
            (_word("hazel"), "direct"),
            (r"绿冻", "fan"),
            (_word("ld"), "fan"),
        ],
    },
    {
        "id": "十六萤", "en": "Izayoi", "branch": "VRP", "gen": "27期", "status": "现役",
        "patterns": [
            (r"十六萤|十六姨|小浣熊|浣熊|浣考子|浣孝子|完考子", "direct"),
            (_word("161"), "direct"),
            (_word("16e"), "direct"),
            (_word("ee"), "direct"),
            (_word("izayoi"), "direct"),
            (r"照夜萤", "fan"),
            (_word("7419"), "fan"),
            (_word("zyy"), "fan"),
        ],
    },
    {
        "id": "克罗雅", "en": "Kloa", "branch": "VRP", "gen": "27期", "status": "现役",
        "patterns": [
            (r"克罗雅|鸭肾|鸭神|雅神|雅小妹|小雅(?!阁|间|集)|雅考子|雅孝子", "direct"),
            (_word("kly"), "direct"),
            (_word("kloa"), "direct"),
            (r"雅团子", "fan"),
            (_word("ytz"), "fan"),
        ],
    },
    {
        "id": "莉蔻", "en": "Liko", "branch": "VRP", "gen": "27期", "status": "现役",
        "patterns": [
            (r"莉蔻|蔻小妹|蔻宝|虾姐|力扣|兔头|兔姐", "direct"),
            (_word("liko"), "direct"),
            (_word("likoliko"), "direct"),
            (r"蔻萝特", "fan"),
            (_word("hlb"), "fan"),
        ],
    },

    # ==================== 26期 (2025.08) ====================
    {
        "id": "犬绒", "en": "Mofu", "branch": "VRP", "gen": "26期", "status": "现役",
        "patterns": [
            (r"犬绒|犬戎|绒姐|绒绒姐|溶解|小绒|蒜蓉蘑菇|大莱狗|绒考子", "direct"),
            (_word("qrmf"), "direct"),
            (_word("mofu"), "direct"),
            (r"(?<![a-zA-Z0-9])qr(?![a-zA-Z0-9]|码)", "direct"),
            (r"绒绒民|沙包民", "fan"),
            (_word("rrm"), "fan"),
        ],
    },
    {
        "id": "柚雨", "en": "Kioi", "branch": "VRP", "gen": "26期", "status": "现役",
        "patterns": [
            (r"柚雨|柚小mei|柚姐|老柚|大鱿条|大柚条", "direct"),
            (r"(?<![炒烤板吃炸煮干])鱿鱼(?!须|丝|圈|游戏|干|饭)", "direct"),
            (_word("kioi"), "direct"),
            (_word("oioi"), "direct"),
            (_word("k101"), "direct"),
            (r"雨烛灵", "fan"),
            (_word("yzl"), "fan"),
        ],
    },
    {
        "id": "能能", "en": "Nori", "branch": "VRP", "gen": "26期", "status": "现役",
        "patterns": [
            (r"(?<![不可才技功还只怎没啥都])能能(?!不|够|力|量|否|干|行|打|看|说|做|玩|吃|买|上|去|来|给|帮|让|把|被|在|是|有|用|撑|顶|扛)", "direct"),
            (r"能能弄你|能能诺丽", "direct"),
            (_word("nori"), "direct"),
            (r"能量球|能亮球", "fan"),
            (_word("nlq"), "fan"),
        ],
    },

    # ==================== 25期 (2025.03) ====================
    {
        "id": "三理", "en": "Mitsuri", "branch": "VRP", "gen": "25期", "status": "现役",
        "patterns": [
            (r"三理|理小妹|李晓梅|理圣|理理理|理宝|蜜籽粒|三理理|今日无理|紫色小猪|理考子", "direct"),
            (_word("mitsuri"), "direct"),
            (_word("mit3uri"), "direct"),
            (r"理电池", "fan"),
            (_word("ldc"), "fan"),
        ],
    },
    {
        "id": "命依", "en": "Mei", "branch": "VRP", "gen": "25期", "status": "现役",
        "patterns": [
            (r"命依|酶区|命宝|(?<![送吃买切块个])小蛋糕(?!店|房)", "direct"),
            (_word("mei"), "direct"),
            (r"契命者", "fan"),
        ],
    },
    {
        "id": "沐毛", "en": "Meme", "branch": "VRP", "gen": "25期", "status": "现役",
        "patterns": [
            (r"沐毛|毛神|毛绳", "direct"),
            (r"小毛(?!线|病|驴|孩|衣|巾|球|笔|毯|绒)", "direct"),
            (r"大毛(?!衣|巾|病|线|毯|熊)", "direct"),
            (r"沐卫星", "fan"),
            (_word("mvx"), "fan"),
        ],
    },
    {
        "id": "妮慕", "en": "Nimue", "branch": "VRP", "gen": "25期", "status": "现役",
        "patterns": [
            (r"妮慕|妮圣", "direct"),
            (_word("nimue"), "direct"),
            (r"慕斯羔", "fan"),
        ],
    },

    # ==================== 24期 (2025.01) ====================
    {
        "id": "泽音", "en": "Melody", "branch": "VRP", "gen": "24期", "status": "现役",
        "patterns": [
            (r"泽音|音姐", "direct"),
            (r"音悦生", "fan"),
        ],
    },

    # ==================== 23期 (2024.07) ====================
    {
        "id": "花礼", "en": "Harei", "branch": "VRP", "gen": "23期", "status": "现役",
        "patterns": [
            (r"花礼|花礼哈雷|鼠姐|🐭姐|鼠神|鼠圣|恨鼠|大黑鼠|小礼(?!物|品|盒|包|服)|鼠考子|鼠孝子", "direct"),
            (_word("harei"), "direct"),
            (r"小礼猫|小礼帽", "fan"),
            (_word("xlm"), "fan"),
        ],
    },
    {
        "id": "水鸟川桃代", "en": "Momoka", "branch": "VRP", "gen": "23期", "status": "现役",
        "patterns": [
            (r"水鸟川桃代|水鸟川|桃代|桃皇", "direct"),
            (_word("momoka"), "direct"),
        ],
    },
    {
        "id": "点酥", "en": "Susu", "branch": "VRP", "gen": "23期", "status": "现役",
        "patterns": [
            (r"点酥|点嘟", "direct"),
            (_word("susu"), "direct"),
        ],
    },

    # ==================== 22期 ====================
    {
        "id": "阿命", "en": "Inochi", "branch": "VRP", "gen": "22期", "status": "毕业/解约",
        "patterns": [(r"阿命", "direct"), (_word("inochi"), "direct")],
    },
    {
        "id": "鬼间", "en": "Kima", "branch": "VRP", "gen": "22期", "status": "毕业/解约",
        "patterns": [(r"鬼间", "direct"), (_word("kima"), "direct")],
    },

    # ==================== 21期 (On the Trip) ====================
    {
        "id": "米汀", "en": "Nagisa", "branch": "VRP", "gen": "21期", "status": "现役",
        "patterns": [
            (r"米汀|米神", "direct"),
            (r"(?<![爆小大纳厘毫微千百十])米米(?!的)", "direct"),
            (_word("nagisa"), "direct"),
            (r"大米派|旁汀生", "fan"),
            (_word("pts"), "fan"),
        ],
    },
    {
        "id": "帕可", "en": "Pako", "branch": "VRP", "gen": "21期", "status": "现役",
        "patterns": [
            (r"帕可|小帕|牢帕|帕姐|帕笑话|略帕", "direct"),
            (_word("pkpk"), "direct"),
            (_word("pako"), "direct"),
            (r"托帕石", "fan"),
            (_word("tps"), "fan"),
        ],
    },
    {
        "id": "雪烛", "en": "Yukisyo", "branch": "VRP", "gen": "21期", "status": "现役",
        "patterns": [
            (r"雪烛", "direct"),
            (_word("yukisyo"), "direct"),
            (r"烛烛虎", "fan"),
            (_word("zzh"), "fan"),
        ],
    },
    {
        "id": "向阳", "en": "Hihi", "branch": "VRP", "gen": "21期", "status": "毕业/解约",
        "patterns": [
            (r"向阳hihi|向阳Hihi", "direct"),
            (_word("hihi"), "direct"),
        ],
    },

    # ==================== 20期 (Kismet & INTRO) ====================
    {
        "id": "兔川弥月", "en": "Mizuki", "branch": "VRP", "gen": "20期", "status": "现役",
        "patterns": [
            (r"兔川弥月|弥月|老弥|小弥|弥妈|弥神|弥区|弥大手|弥考|弥孝子|弥弥", "direct"),
            (_word("mizuki"), "direct"),
            (r"小?博兔", "fan"),
            (_word("xbt"), "fan"),
        ],
    },
    {
        "id": "入福步", "en": "Irifuku Ayumi", "branch": "VRP", "gen": "20期", "status": "毕业/解约",
        "patterns": [(r"入福步", "direct")],
    },
    {
        "id": "离枝", "en": "Richi", "branch": "VRP", "gen": "20期", "status": "毕业/解约",
        "patterns": [(r"离枝", "direct")],
    },
    {
        "id": "蜜言", "en": "Mikoto", "branch": "VRP", "gen": "20期", "status": "毕业/解约",
        "patterns": [(r"蜜言", "direct")],
    },
    {
        "id": "漆羽", "en": "Urushiha", "branch": "VRP", "gen": "20期", "status": "毕业/解约",
        "patterns": [(r"漆羽", "direct")],
    },
    {
        "id": "晴一", "en": "Haruichi", "branch": "VRP", "gen": "20期", "status": "毕业/解约",
        "patterns": [(r"晴一", "direct")],
    },

    # ==================== 19期 (2023.06) ====================
    {
        "id": "雨纪", "en": "Ameki", "branch": "VRP", "gen": "19期", "status": "现役",
        "patterns": [
            (r"雨纪|杨佳敏|雨宝|(?<!东北)雨姐|香蓝毛|雨考子|雨孝子|雨国|恨雨|小福蝶|🦋☔", "direct"),
            (r"(?<![下场阵毛暴])小雨(?!点|滴|天|伞|衣)", "direct"),
            (r"好女孩儿?", "direct"),
            (_word("yjm"), "direct"),
            (_word("ameki"), "direct"),
            (r"雨花糖", "fan"),
            (_word("yht"), "fan"),
        ],
    },
    {
        "id": "哎小呜", "en": "Awu", "branch": "VRP", "gen": "19期", "status": "现役",
        "patterns": [
            (r"哎小呜|小呜|呜神|老棉裤|乘黄", "direct"),
            (_word("a5"), "direct"),
            (_word("awu"), "direct"),
        ],
    },
    {
        "id": "未知夜", "en": "Michiya", "branch": "VRP", "gen": "19期", "status": "现役",
        "patterns": [
            (r"未知夜|夜姐|米奇鸭|椰汁女王", "direct"),
            (_word("mcy"), "direct"),
            (_word("michiya"), "direct"),
            (r"烛台人", "fan"),
        ],
    },
    {
        "id": "初濑", "en": "Hatsuse", "branch": "VRP", "gen": "19期", "status": "毕业/解约",
        "patterns": [(r"初濑", "direct"), (_word("hatsuse"), "direct")],
    },

    # ==================== 18期 (2023.02) ====================
    {
        "id": "栞栞", "en": "Shiori", "branch": "VRP", "gen": "18期", "status": "现役",
        "patterns": [
            (r"栞栞|小栞|栞神|栞姐|小?海獭|小孩獭|小孩儿|西柚里", "direct"),
            (_word("shiori"), "direct"),
            (r"獭獭栞|獭獭", "fan"),
            (r"(?<![不要别反a-zA-Z0-9])ttk(?![a-zA-Z0-9])", "fan"),
        ],
    },
    {
        "id": "伊舞", "en": "Eve", "branch": "VRP", "gen": "18期", "status": "毕业/解约",
        "patterns": [(r"伊舞", "direct")],
    },
    {
        "id": "欧珀", "en": "Opal", "branch": "VRP", "gen": "18期", "status": "毕业/解约",
        "patterns": [(r"欧珀", "direct")],
    },

    # ==================== 17期 (2022.09) ====================
    {
        "id": "岁己", "en": "Sui", "branch": "VRP", "gen": "17期", "status": "现役",
        "patterns": [
            (r"岁己|岁已|岁几|小岁|岁岁|岁神|岁宝|岁酱|岁姨|饼干岁", "direct"),
            (_word("bgs"), "fan"),
        ],
    },
    {
        "id": "莱恩", "en": "Leo", "branch": "VRP", "gen": "17期", "status": "现役",
        "patterns": [(r"莱恩", "direct")],
    },
    {
        "id": "江乱", "en": "Era", "branch": "VRP", "gen": "17期", "status": "毕业/解约",
        "patterns": [(r"江乱", "direct")],
    },

    # ==================== 16期 (2022.01) ====================
    {
        "id": "雾深", "en": "Girimi", "branch": "VRP", "gen": "16期", "status": "现役",
        "patterns": [(r"雾深|嘎啦米", "direct"), (_word("girimi"), "direct")],
    },
    {
        "id": "希维", "en": "Sybil", "branch": "VRP", "gen": "16期", "status": "毕业/解约",
        "patterns": [(r"希维", "direct"), (_word("sybil"), "direct")],
    },
    {
        "id": "狩砂", "en": "Karisa", "branch": "VRP", "gen": "16期", "status": "毕业/解约",
        "patterns": [(r"狩砂", "direct"), (_word("karisa"), "direct")],
    },
    {
        "id": "希侑", "en": "Kiyuu", "branch": "VRP", "gen": "16期", "status": "毕业/解约",
        "patterns": [(r"希侑", "direct"), (_word("kiyuu"), "direct")],
    },

    # ==================== 15期 (2021.10) ====================
    {
        "id": "尤格", "en": "Yog", "branch": "VRP", "gen": "15期", "status": "现役",
        "patterns": [(r"尤格", "direct")],
    },
    {
        "id": "暴食", "en": "Hunger", "branch": "VRP", "gen": "15期", "status": "现役",
        "patterns": [(r"暴食hunger|暴食(?!症|一顿|暴饮)", "direct")],
    },
    {
        "id": "克克", "en": "Keke", "branch": "VRP", "gen": "15期", "status": "毕业/解约",
        "patterns": [(r"克克(?!制|服|斯)", "direct")],
    },
    {
        "id": "友夏", "en": "Uka", "branch": "VRP", "gen": "15期", "status": "毕业/解约",
        "patterns": [(r"友夏", "direct")],
    },

    # ==================== 14期 (2021.07) ====================
    {
        "id": "瑞娅", "en": "Rhea", "branch": "VRP", "gen": "14期", "status": "现役",
        "patterns": [
            (r"瑞娅|瑞姨|瑞姐|小瑞|瑞宝", "direct"),
            (_word("rhea"), "direct"),
            (r"瑞世糖", "fan"),
            (_word("rst"), "fan"),
        ],
    },
    {
        "id": "库伽", "en": "Hakuja", "branch": "VRP", "gen": "14期", "status": "现役",
        "patterns": [(r"库伽", "direct"), (_word("hakuja"), "direct")],
    },
    {
        "id": "恋诗夜", "en": "Koxia", "branch": "VRP", "gen": "14期", "status": "毕业/解约",
        "patterns": [(r"恋诗夜|框姐", "direct"), (_word("koxia"), "direct")],
    },
    {
        "id": "未羽", "en": "Miyu", "branch": "VRP", "gen": "14期", "status": "毕业/解约",
        "patterns": [(r"未羽", "direct")],
    },
    {
        "id": "夜宫", "en": "Yomiya", "branch": "VRP", "gen": "14期", "status": "毕业/解约",
        "patterns": [(r"夜宫", "direct")],
    },

    # ==================== 13期 (2021.05) ====================
    {
        "id": "轴伊", "en": "Joi", "branch": "VRP", "gen": "13期", "status": "现役",
        "patterns": [(r"轴伊|轴宝|小轴", "direct"), (_word("joi"), "direct"), (r"轴芯", "fan")],
    },
    {
        "id": "桃星", "en": "Tocci", "branch": "VRP", "gen": "13期", "status": "现役",
        "patterns": [(r"桃星", "direct"), (_word("tocci"), "direct")],
    },
    {
        "id": "吉吉", "en": "Kiti", "branch": "VRP", "gen": "13期", "status": "现役",
        "patterns": [
            (r"吉吉开台|吉吉前辈|吉吉姐|吉吉kiti|(?<![的陶小大没无有长短])吉吉(?!，|,|。|小|大|草|国王|哈迪德|长|短|硬|软|痒|疼|痛)", "direct"),
            (_word("kiti"), "direct"),
        ],
    },
    {
        "id": "绮楼", "en": "Qilou", "branch": "VRP", "gen": "13期", "status": "现役",
        "patterns": [(r"绮楼", "direct")],
    },

    # ==================== 12期 (2021.03) ====================
    {
        "id": "勾檀", "en": "Mayumi", "branch": "VRP", "gen": "12期", "status": "现役",
        "patterns": [(r"勾檀|勾神|麻尤米|勾勾", "direct"), (_word("mayumi"), "direct"), (r"小脑檀", "fan")],
    },
    {
        "id": "九十九", "en": "Tsukumo", "branch": "VRP", "gen": "12期", "status": "毕业/解约",
        "patterns": [(r"九十九(?!万|个|块|元|分|天|年)", "direct")],
    },
    {
        "id": "犬童", "en": "Kendou", "branch": "VRP", "gen": "12期", "status": "毕业/解约",
        "patterns": [(r"犬童", "direct")],
    },
    {
        "id": "蕾米", "en": "Remi", "branch": "VRP", "gen": "12期", "status": "毕业/解约",
        "patterns": [(r"蕾米(?!莉亚)", "direct")],
    },

    # ==================== 11期 (2020.12) ====================
    {
        "id": "千幽", "en": "Chiyuu", "branch": "VRP", "gen": "11期", "status": "现役",
        "patterns": [(r"千幽|千神", "direct"), (_word("chiyuu"), "direct"), (_word("21g"), "fan")],
    },
    {
        "id": "伊深", "en": "Imi", "branch": "VRP", "gen": "11期", "status": "毕业/解约",
        "patterns": [(r"伊深", "direct")],
    },
    {
        "id": "田野柴", "en": "Tanoshiba", "branch": "VRP", "gen": "11期", "status": "毕业/解约",
        "patterns": [(r"田野柴", "direct")],
    },
    {
        "id": "茉里", "en": "Mari", "branch": "VRP", "gen": "11期", "status": "毕业/解约",
        "patterns": [(r"茉里", "direct")],
    },

    # ==================== 10期 (2020.09) ====================
    {
        "id": "勺", "en": "Shaun", "branch": "VRP", "gen": "10期", "status": "现役",
        "patterns": [(r"勺肖恩|勺shaun|小勺(?!子)", "direct"), (_word("shaun"), "direct")],
    },
    {
        "id": "悠亚", "en": "Yua", "branch": "VRP", "gen": "10期", "status": "毕业/解约",
        "patterns": [(r"悠亚", "direct"), (_word("yua"), "direct")],
    },
    {
        "id": "星宸", "en": "Sirius", "branch": "VRP", "gen": "10期", "status": "现役",
        "patterns": [(r"星宸", "direct")],
    },
    {
        "id": "瑞芙", "en": "Reve", "branch": "VRP", "gen": "10期", "status": "现役",
        "patterns": [(r"瑞芙", "direct")],
    },

    # ==================== 9期 (2020.08) ====================
    {
        "id": "若月千春", "en": "Chiharu", "branch": "VRP", "gen": "9期", "status": "现役",
        "patterns": [(r"若月千春|千春", "direct"), (_word("chiharu"), "direct")],
    },
    {
        "id": "清良", "en": "Kiyora", "branch": "VRP", "gen": "9期", "status": "毕业/解约",
        "patterns": [(r"清良", "direct")],
    },
    {
        "id": "卡欧斯", "en": "Chaos", "branch": "VRP", "gen": "9期", "status": "毕业/解约",
        "patterns": [(r"卡欧斯", "direct")],
    },

    # ==================== 7-8期 ====================
    {
        "id": "桃濑雪绘", "en": "Yukie", "branch": "VRP", "gen": "7期", "status": "现役",
        "patterns": [
            (r"桃濑雪绘|雪绘|雪老先生|雪老师|雪老祖|小雪咪", "direct"),
            (r"(?<!蜜)雪王(?!蜜雪)", "direct"),
            (_word("yukie"), "direct"),
            (r"态度人", "fan"),
        ],
    },
    {
        "id": "沙夜", "en": "Saya", "branch": "VRP", "gen": "7期", "status": "现役",
        "patterns": [(r"沙夜", "direct")],
    },
    {
        "id": "夜之中星也", "en": "Seiya", "branch": "VRP", "gen": "7期", "status": "毕业/解约",
        "patterns": [(r"夜之中星也|星也", "direct")],
    },
    {
        "id": "花留", "en": "Karu", "branch": "VRP", "gen": "8期", "status": "毕业/解约",
        "patterns": [(r"花留", "direct")],
    },
    {
        "id": "紫纪", "en": "Shiki", "branch": "VRP", "gen": "8期", "status": "毕业/解约",
        "patterns": [(r"紫纪", "direct")],
    },
    {
        "id": "帕克丝", "en": "Pax", "branch": "VRP", "gen": "8期", "status": "毕业/解约",
        "patterns": [(r"帕克丝", "direct")],
    },
    {
        "id": "萨麦尔", "en": "Samael", "branch": "VRP", "gen": "8期", "status": "毕业/解约",
        "patterns": [(r"萨麦尔", "direct")],
    },

    # ==================== 6期 ====================
    {
        "id": "阿萨", "en": "Aza", "branch": "VRP", "gen": "6期", "status": "现役",
        "patterns": [
            (r"阿萨|咋子哥|小咋|萨宝|张高达", "direct"),
            (r"(?<![区站台鱼牙圈社团])一哥", "direct"),
            (_word("aza"), "direct"),
            (r"小毛线", "fan"),
            (_word("xmx"), "fan"),
        ],
    },
    {
        "id": "罗伊", "en": "Roi", "branch": "VRP", "gen": "6期", "status": "毕业/解约",
        "patterns": [(r"罗伊", "direct"), (_word("roza"), "direct")],
    },
    {
        "id": "八木迪之", "en": "Yagi", "branch": "VRP", "gen": "6期", "status": "现役",
        "patterns": [(r"八木迪之|八木|老八和吉吉|神秘人老八", "direct")],
    },
    {
        "id": "度人", "en": "Tabibito", "branch": "VRP", "gen": "6期", "status": "现役",
        "patterns": [
            (r"(?<![态角热尺程力维深高宽长速进密强浓温幅频限满纯精适过极重轻大风气量])度人(?!间)", "direct"),
            (r"渡人(?=和沙夜|直播)", "direct"),
        ],
    },

    # ==================== 1-5期 ====================
    {
        "id": "七海", "en": "Nana7mi", "branch": "VRP", "gen": "2期", "status": "现役",
        "patterns": [
            (r"七海|海子姐|海小妹|娜娜米|海海|海神", "direct"),
            (r"(?<![青大里])海子(?!诗|的诗)", "direct"),
            (_word("nana7mi"), "direct"),
            (_word("nanami"), "direct"),
            (r"脆鲨", "fan"),
        ],
    },
    {
        "id": "光一", "en": "Kouichi", "branch": "VRP", "gen": "2期", "status": "现役",
        "patterns": [
            (r"中单光一|光神(?!圣|经|奇|器)|(?<![阳目眼时灯月星闪灵白红蓝绿金银余波])光一(?!闪|下|点|样|看|想|听|说|个|次|天|年)", "direct"),
            (_word("zdgy"), "direct"),
            (_word("kouichi"), "direct"),
            (r"小中单", "fan"),
        ],
    },
    {
        "id": "艾因", "en": "Eine", "branch": "VRP", "gen": "1期", "status": "现役",
        "patterns": [(r"艾因(?!斯坦)", "direct"), (_word("eine"), "direct")],
    },
    {
        "id": "琉绮", "en": "Ruki", "branch": "VRP", "gen": "1期", "status": "毕业/解约",
        "patterns": [(r"琉绮", "direct"), (_word("ruki"), "direct")],
    },
    {
        "id": "弥希", "en": "Miki", "branch": "VRP", "gen": "5期", "status": "毕业/解约",
        "patterns": [(r"弥希", "direct"), (_word("mxmk"), "direct"), (_word("miki"), "direct"), (r"(?<!老)弥人(?!设)", "fan")],
    },
    {
        "id": "真绯瑠", "en": "Mahiru", "branch": "VRP", "gen": "5期", "status": "现役",
        "patterns": [(r"真绯瑠", "direct"), (_word("mahiru"), "direct"), (_word("mhr"), "direct")],
    },
    {
        "id": "星弥", "en": "Hoshimi", "branch": "VRP", "gen": "5期", "status": "毕业/解约",
        "patterns": [(r"星弥", "direct")],
    },
    {
        "id": "无理", "en": "Muri", "branch": "VRP", "gen": "3期", "status": "毕业/解约",
        "patterns": [(r"无理muri", "direct"), (_word("muri"), "direct")],
    },
    {
        "id": "有加", "en": "Plus", "branch": "VRP", "gen": "4期", "status": "毕业/解约",
        "patterns": [(r"有加plus|有加姐姐", "direct")],
    },

    # ==================== VR Link ====================
    {
        "id": "阿梓", "en": "Azusa", "branch": "Link", "gen": "Link", "status": "现役",
        "patterns": [
            (r"阿梓|梓神|梓宝|小孩梓", "direct"),
            (r"(?<![老的最])资深(?!老|的|胡萝卜|管人|吧友|粉丝|观众|玩家|人士|厨|宅|粉|打工人|用户|编辑|媒体|医生|老师|水友|二刺猿|博兔|绿冻|小礼|雨花|托帕|旁汀|理电|绒绒|脆鲨|小毛|态|xln|xlm|xbt|xfy|yls|zyy|ld|yht|rrm|pts|ldc|tps|rst|nth|xhz)", "direct"),
            (_word("azusa"), "direct"),
            (_word("xhz"), "fan"),
        ],
    },
    {
        "id": "明前奶绿", "en": "Mingqian Nailv", "branch": "Link", "gen": "Link", "status": "现役",
        "patterns": [
            (r"明前奶绿|奶绿(?!茶)|奶姐|奶宝宝", "direct"),
            (r"奶糖花", "fan"),
            (_word("nth"), "fan"),
        ],
    },
    {
        "id": "小可学妹", "en": "Kero", "branch": "Link", "gen": "Link", "status": "现役",
        "patterns": [
            (r"小可学妹", "direct"),
            (r"小可(?!爱|能|怜|惜|口|乐|怕|以)", "direct"),
            (_word("kero"), "direct"),
        ],
    },
    {
        "id": "沐霂", "en": "Queenie", "branch": "Link", "gen": "Link(四禧丸子)", "status": "现役",
        "patterns": [(r"沐霂|牛队", "direct"), (_word("mumu"), "direct")],
    },
    {
        "id": "梨安", "en": "Lian", "branch": "Link", "gen": "Link(四禧丸子)", "status": "现役",
        "patterns": [(r"梨安|大梨", "direct")],
    },
    {
        "id": "恬豆", "en": "Bekki", "branch": "Link", "gen": "Link(四禧丸子)", "status": "现役",
        "patterns": [
            (r"恬豆|豆姨", "direct"),
            (r"(?<![个小大红绿黑黄白土豆豌蚕毛扁四季])豆豆(?!眼|鞋|的)", "direct"),
            (r"恬豆包", "fan"),
            (_word("tdb"), "fan"),
        ],
    },
    {
        "id": "又一", "en": "Yoyi", "branch": "Link", "gen": "Link(四禧丸子)", "status": "现役",
        "patterns": [
            (r"又一(?:yoyi|毕业|休眠|停播|直播|唱歌|皮套|立绘|模型|单推|粉丝|切片|录播|动态|回来|联动|的|啊|呢|吧|吗|了|、|，|,|。|！|!|？|\?|\+|\s|$)|(?<![这那])又一(?=充电|不举|又一)", "direct"),
            (r"酥酥又", "fan"),
            (_word("ssy"), "fan"),
        ],
    },
    {
        "id": "安堂稻荷", "en": "Andou Inari", "branch": "Link", "gen": "Link", "status": "现役",
        "patterns": [(r"安堂稻荷|安堂", "direct")],
    },
    {
        "id": "宫园凛", "en": "Miyazono Rin", "branch": "Link", "gen": "Link", "status": "现役",
        "patterns": [(r"宫园凛", "direct")],
    },
    {
        "id": "诺莺", "en": "Nox", "branch": "Link", "gen": "Link", "status": "现役",
        "patterns": [(r"诺莺", "direct")],
    },
    {
        "id": "糯依", "en": "Noi", "branch": "Link", "gen": "Link", "status": "毕业/解约",
        "patterns": [(r"糯依", "direct")],
    },
    {
        "id": "蜜球兔", "en": "Mitsusa", "branch": "Link", "gen": "Link", "status": "毕业/解约",
        "patterns": [(r"蜜球兔", "direct"), (_word("mitsusa"), "direct")],
    },

    # ==================== VR Star ====================
    {
        "id": "菜菜子", "en": "Nanako", "branch": "Star", "gen": "Star", "status": "现役",
        "patterns": [(r"菜菜子", "direct"), (_word("nanako"), "direct")],
    },
    {
        "id": "祖娅纳惜", "en": "Aria", "branch": "Star", "gen": "Star", "status": "毕业/解约",
        "patterns": [(r"祖娅纳惜", "direct")],
    },
    {
        "id": "泠鸢yousa", "en": "Yousa", "branch": "Star", "gen": "Star", "status": "毕业/解约",
        "patterns": [(r"泠鸢", "direct")],
    },
]

# Non-VR crossover figures frequently discussed in vr信吧 (tracked separately for context, NOT in VR main ranking)
EXTERNAL_FIGURES = [
    {"id": "久远澪(非VR·个人势)", "patterns": [(r"久远澪|澪距离|三数字", "direct"), (_word("910"), "direct")]},
    {"id": "东爱璃(非VR·PSPLive)", "patterns": [(r"东爱璃|狍跌|月光狍", "direct")]},
    {"id": "礼墨(非VR·PSPLive)", "patterns": [(r"礼墨", "direct")]},
    {"id": "笙歌/塔神(非VR·PSPLive)", "patterns": [(r"牢塔|塔神|笙歌", "direct")]},
]

def compile_roster():
    compiled = []
    for entry in VR_ROSTER:
        pats = [(re.compile(p, re.IGNORECASE), t) for p, t in entry["patterns"]]
        compiled.append({**entry, "compiled": pats})
    return compiled

def compile_external():
    compiled = []
    for entry in EXTERNAL_FIGURES:
        pats = [(re.compile(p, re.IGNORECASE), t) for p, t in entry["patterns"]]
        compiled.append({**entry, "compiled": pats})
    return compiled


# Official Bilibili UIDs (mid) for real-time daily avatar sync across all 112 VR members
VR_BILIBILI_MIDS = {
    # VRP 29期
    "白石真": 2060951902,
    "凛凛奈": 2104338047,
    "灯久": 2089290293,
    "池野原": 1353427874,
    # VRP 28期
    "小松绿": 1891335475,
    "枝堇": 1150976664,
    "灯羽啾": 2138961136,
    "四时小路": 1512246445,
    # VRP 27期
    "灰泽满": 1298779265,
    "十六萤": 1149064559,
    "克罗雅": 2091418780,
    "莉蔻": 1536601294,
    # VRP 26期
    "犬绒": 1125641408,
    "柚雨": 1096820127,
    "能能": 1439370289,
    # VRP 25期
    "三理": 2030198123,
    "命依": 1985811151,
    "沐毛": 1848752274,
    "妮慕": 1085959883,
    # VRP 24期
    "泽音": 1203217682,
    # VRP 23期
    "花礼": 1048135385,
    "水鸟川桃代": 2040984069,
    "点酥": 1323355750,
    # VRP 22期
    "阿命": 1526446007,
    "鬼间": 1570525137,
    # VRP 21期
    "米汀": 2124647716,
    "帕可": 1978590132,
    "雪烛": 2039332008,
    "向阳": 1694351351,
    # VRP 20期
    "兔川弥月": 1789460279,
    "入福步": 1297910179,
    "离枝": 2080519347,
    "蜜言": 1609795310,
    "漆羽": 2057377595,
    "晴一": 1616183604,
    # VRP 19期
    "雨纪": 1932862336,
    "哎小呜": 1567394869,
    "未知夜": 1296515170,
    "初濑": 1711724633,
    # VRP 18期
    "栞栞": 1609526545,
    "伊舞": 1542516095,
    "欧珀": 1827139579,
    # VRP 17期
    "岁己": 1954091502,
    "莱恩": 1116072703,
    "江乱": 1739085910,
    # VRP 16期
    "雾深": 1484169431,
    "希维": 1405589619,
    "狩砂": 690608714,
    "希侑": 1155425566,
    # VRP 15期
    "尤格": 690608709,
    "暴食": 690608710,
    "克克": 690608711,
    "友夏": 690608712,
    # VRP 14期
    "瑞娅": 690608698,
    "库伽": 690608695,
    "恋诗夜": 690608690,
    "未羽": 690608692,
    "夜宫": 690608689,
    # VRP 13期
    "轴伊": 61639371,
    "桃星": 690608704,
    "吉吉": 690608688,
    "绮楼": 690608696,
    # VRP 12期
    "勾檀": 690608693,
    "九十九": 690608702,
    "犬童": 690608701,
    "蕾米": 690608687,
    # VRP 11期
    "千幽": 690608691,
    "伊深": 690608694,
    "田野柴": 690608706,
    "茉里": 690608686,
    # VRP 10期
    "勺": 666726801,
    "悠亚": 666726799,
    "星宸": 666726800,
    "瑞芙": 666726802,
    # VRP 9期
    "若月千春": 558070433,
    "清良": 558070436,
    "卡欧斯": 628292881,
    # VRP 7期
    "桃濑雪绘": 56748733,
    "沙夜": 490331391,
    "夜之中星也": 319810877,
    # VRP 8期
    "花留": 370687588,
    "紫纪": 370687372,
    "帕克丝": 370688671,
    "萨麦尔": 370689210,
    # VRP 6期
    "阿萨": 480680646,
    "罗伊": 480745939,
    "八木迪之": 480675481,
    "度人": 474369808,
    # VRP 2期
    "七海": 434334701,
    "光一": 434401868,
    # VRP 1期
    "艾因": 421267475,
    "琉绮": 420249427,
    # VRP 5期
    "弥希": 477317922,
    "真绯瑠": 477306079,
    "星弥": 477342747,
    # VRP 3期
    "无理": 455916618,
    # VRP 4期
    "有加": 472845978,
    # Link Link
    "阿梓": 7706705,
    "明前奶绿": 2132180406,
    "小可学妹": 14387072,
    # Link Link(四禧丸子)
    "沐霂": 1878154667,
    "梨安": 1900141897,
    "恬豆": 1660392980,
    "又一": 1217754423,
    # Link Link
    "安堂稻荷": 392505232,
    "宫园凛": 12485637,
    "诺莺": 529249,
    "糯依": 176836079,
    "蜜球兔": 1750561,
    # Star Star
    "菜菜子": 595407557,
    "祖娅纳惜": 3046429,
    "泠鸢yousa": 282994,
}
