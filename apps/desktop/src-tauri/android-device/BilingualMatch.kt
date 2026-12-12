package com.forgeai.app

/** Offline Persian <-> English matching for contact and file names: meaning groups plus a phonetic skeleton. */
object BilingualMatch {
    private val groups = listOf(
        "عکس تصویر photo image picture pic pictures photos images", "فیلم ویدیو ویدئو video movie videos movies",
        "موسیقی موزیک آهنگ music song audio", "دانلود download downloads", "سند مدرک اسناد مدارک document documents doc docs",
        "گزارش report", "رزومه resume cv", "فاکتور invoice", "قرارداد contract", "پروژه project", "دوربین camera dcim",
        "صدا ضبط voice recording recordings", "پشتیبان بکاپ backup", "کتاب book", "اسکرین‌شات screenshot screenshots",
        "مامان مادر mom mum mother", "بابا پدر dad father", "داداش برادر brother bro", "خواهر آبجی sister", "همسر wife husband",
        "خاله عمه aunt", "دایی عمو uncle", "خانه خونه home", "کار اداره work office", "دکتر doctor dr", "مهندس engineer eng",
        "آقا mr", "خانم mrs ms", "شرکت company", "فروشگاه مغازه shop store",
    ).map { line -> line.split(' ').map(AssistantTools::normalize).flatMap { it.split(' ') }.toSet() }

    private val persian = Regex("[\\u0600-\\u06FF]")
    private val latin = Regex("[a-z]")

    /** Consonant skeleton shared by both scripts, e.g. علی / Ali -> "al", محمد / Mohammad -> "mhmd". */
    fun skeleton(word: String): String {
        val out = StringBuilder()
        if (persian.containsMatchIn(word)) {
            word.forEachIndexed { i, c ->
                out.append(when (c) {
                    'ا', 'آ', 'ع' -> if (i == 0) "a" else ""
                    'ب' -> "b"; 'پ' -> "p"; 'ت', 'ط' -> "t"; 'ث', 'س', 'ص' -> "s"; 'ج' -> "j"; 'چ' -> "c"; 'ح', 'ه' -> "h"; 'خ' -> "x"
                    'د' -> "d"; 'ذ', 'ز', 'ض', 'ظ', 'ژ' -> "z"; 'ر' -> "r"; 'ش' -> "S"; 'غ', 'ق' -> "q"; 'ف' -> "f"; 'ک' -> "k"
                    'گ' -> "g"; 'ل' -> "l"; 'م' -> "m"; 'ن' -> "n"; 'و' -> if (i == 0) "v" else ""; 'ی' -> if (i == 0) "y" else ""
                    else -> if (c.isDigit()) c.toString() else ""
                })
            }
            if (out.length > 1 && word.endsWith('ه')) out.setLength(out.length - 1)
        } else {
            val w = word.replace("kh", "x").replace("sh", "S").replace("gh", "q").replace("ch", "c").replace("zh", "z")
                .replace("ph", "f").replace("th", "t").replace("ck", "k").replace('w', 'v')
            w.forEachIndexed { i, c ->
                out.append(when (c) {
                    'a', 'e', 'i', 'o', 'u' -> if (i == 0) "a" else ""
                    'y', 'v' -> if (i == 0) c.toString() else ""
                    'c' -> if (w.getOrNull(i + 1)?.let { it in "eiy" } == true) "s" else if (w.length > 1) "k" else "c"
                    else -> c.toString()
                })
            }
            if (out.length > 1 && w.endsWith('h')) out.setLength(out.length - 1)
        }
        return out.toString().replace(Regex("(.)\\1+"), "$1")
    }

    private fun words(value: String) = AssistantTools.normalize(value).split(' ', '(', ')', '[', ']').filter { it.isNotEmpty() }

    private fun same(query: String, name: String): Boolean {
        if (name.contains(query)) return true
        if (groups.any { query in it && name in it }) return true
        val cross = (persian.containsMatchIn(query) && latin.containsMatchIn(name)) || (latin.containsMatchIn(query) && persian.containsMatchIn(name))
        if (!cross) return false
        val a = skeleton(query)
        val b = skeleton(name)
        return a.length >= 2 && (a == b || (a.length >= 4 && b.startsWith(a)))
    }

    /** Every query word must match some word of the name. */
    fun matches(query: String, name: String): Boolean {
        val whole = AssistantTools.normalize(name)
        val parts = words(name)
        val wanted = words(query)
        return wanted.isNotEmpty() && wanted.all { q -> whole.contains(q) || parts.any { same(q, it) } }
    }
}
