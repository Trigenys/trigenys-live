package com.trigenys.live

import android.app.Application

class TrigenysLiveApp : Application() {
    val container: AppContainer by lazy { AppContainer(this) }
}
