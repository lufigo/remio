package cz.remio.android.di

import android.content.Context
import androidx.room3.Room
import androidx.sqlite.driver.bundled.BundledSQLiteDriver
import cz.remio.core.db.RemioDb
import cz.remio.core.db.RoomLocalStore
import cz.remio.core.db.RoomNotesCache
import cz.remio.core.notes.NotesCache
import cz.remio.core.sync.LocalStore
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object AppModule {
    @Provides @Singleton
    fun db(@ApplicationContext ctx: Context): RemioDb =
        Room.databaseBuilder<RemioDb>(ctx, ctx.getDatabasePath("remio.db").absolutePath).setDriver(BundledSQLiteDriver()).build()

    @Provides @Singleton
    fun notesCache(db: RemioDb): NotesCache = RoomNotesCache(db)

    @Provides @Singleton
    fun store(db: RemioDb): LocalStore = RoomLocalStore(db)
}
